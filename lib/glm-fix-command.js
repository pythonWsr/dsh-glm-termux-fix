/**
 * `/glm-fix` command handler (FR-8).
 *
 * The handler only reads the current route and the global pi-ai patch state,
 * and mutates the in-memory prompt overrides for the invoking Session. It never
 * appends model messages, edits profile/patch files, changes permission or
 * approval policy, or touches another Session's overrides. The command runtime
 * itself records the usual command audit events; this module does not create
 * any model-visible message.
 */
import {
  ALL_FEATURE,
  PROMPT_FEATURES,
  TEXT_CONTENT_FEATURE,
  clearPromptOverrides,
  effectivePromptFeature,
  hasPromptOverrides,
  isPromptFeature,
  promptFeatureConfigKey,
  promptFeatureSource,
  resolveFeatureToken,
  setPromptOverride,
} from './session-overrides.js'
import { classifyToolNames, presentationLabel } from './tool-presentation.js'

const HELP_TEXT = [
  '用法: /glm-fix [status|on|off|reset|help|<feature> on|off]',
  '',
  '- /glm-fix 或 /glm-fix status：显示本会话的路由、各提示项生效状态与来源，以及全局 text-content 补丁状态',
  '- /glm-fix on | off：打开/关闭本会话全部提示类修复（read-permission、readonly-command、permission-mode）',
  '- /glm-fix <feature> on | off：按项开关；all 表示全部提示类修复',
  '  feature 可用名: read-permission / readPermissionClarification, readonly-command / readOnlyCommandExecution,',
  '                  permission-mode / permissionModeGuidance, text-content / textContentCompat, all',
  '- /glm-fix reset：清除本会话覆盖，恢复插件配置默认值',
  '- /glm-fix help：显示本帮助',
  '',
  '作用域：会话覆盖仅对当前会话生效，保存在进程内；重启 DSH 或重载插件后恢复配置默认。',
  '命令不会修改 profile 配置、上游 pi-ai 文件、真实权限/审批策略或其它会话。',
  'text-content 是进程级上游 pi-ai 补丁，不能按会话切换；只能通过配置 + 重载/重启，或 scripts/patch-pi-ai.mjs apply|revert 处理。',
  'status 会显示 pi-ai 目标文件、版本、运行时解析路径、其他副本与警告；文件状态 applied 不能单独证明当前进程已加载该副本，必要时重启 DSH。',
  '提示段只对 GLM/智谱路由生效；在非 GLM/智谱路由的会话中，命令可运行并保存覆盖，但提示段不会输出。',
  '提示段会按当前工具呈现自动适配：direct 模式直接调用 read/bash；PTC/Code Mode 顶层仅 run_code，其他工具通过 run_code 内的 tools.* SDK 绑定调用。',
  '命令本身不产生模型消息；未知参数返回错误且不改变任何状态。',
].join('\n')

function currentRoute(agent) {
  try {
    const selection = agent?.model?.current?.()
    if (selection !== undefined && typeof selection.provider === 'string') {
      return {
        provider: selection.provider,
        model: typeof selection.model === 'string' ? selection.model : '?',
      }
    }
  } catch {
    // Fall back to the last request context.
  }
  try {
    const context = agent?.session?.requestContext?.()
    if (context !== undefined && typeof context.provider === 'string') {
      return {
        provider: context.provider,
        model: typeof context.model === 'string' ? context.model : '?',
      }
    }
  } catch {
    // Fall back to the agent's configured options.
  }
  const options = agent?.options
  if (options !== undefined && (typeof options.provider === 'string' || typeof options.model === 'string')) {
    return {
      provider: typeof options.provider === 'string' ? options.provider : '?',
      model: typeof options.model === 'string' ? options.model : '?',
    }
  }
  return null
}

function routeLabel(route) {
  return route === null ? 'unknown' : `${route.provider}/${route.model}`
}

function onOff(value) {
  return value === true ? 'on' : 'off'
}

function describePatch(patch) {
  if (patch === null || patch === undefined || typeof patch !== 'object') return 'unknown'
  const state = typeof patch.state === 'string' ? patch.state : 'unknown'
  const details = []
  if (typeof patch.origin === 'string' && patch.origin.length > 0) details.push(`origin=${patch.origin}`)
  if (typeof patch.version === 'string' && patch.version.length > 0) details.push(`pi-ai=${patch.version}`)
  return details.length > 0 ? `${state} (${details.join(', ')})` : state
}

function sourceLabel(source) {
  return source === 'session' ? '会话覆盖' : '配置默认'
}

function configDefault(feature, config) {
  const key = promptFeatureConfigKey(feature.id)
  return key !== undefined && config[key] === true
}

function buildStatusText({ agent, config, isGlmRoute, getPatchStatus, getToolNames }) {
  const route = currentRoute(agent)
  const glm = route !== null && isGlmRoute(route.provider, config.glmProviderNames)
  const session = agent?.session
  const toolNames = typeof getToolNames === 'function' ? getToolNames(agent) : null
  const presentation = classifyToolNames(toolNames)
  const lines = [
    'GLM fix 状态（当前会话）',
    `路由: ${routeLabel(route)}（${route === null ? '未知路由' : glm ? 'GLM/智谱: 是' : 'GLM/智谱: 否，提示段在本会话不生效'}）`,
    `工具呈现: ${presentationLabel(presentation)}`,
    `会话覆盖: ${hasPromptOverrides(session) ? '有（仅当前会话，进程内保存）' : '无（使用配置默认）'}`,
  ]
  for (const feature of PROMPT_FEATURES) {
    const fallback = configDefault(feature, config)
    const effective = effectivePromptFeature(session, feature.id, fallback)
    const source = promptFeatureSource(session, feature.id)
    const inactive = glm ? '' : ' — 当前非 GLM/智谱路由，不生效'
    lines.push(`- ${feature.id}: ${onOff(effective)}（来源: ${sourceLabel(source)}；配置默认: ${onOff(fallback)}）${inactive}`)
  }
  const patch = typeof getPatchStatus === 'function' ? getPatchStatus() : null
  lines.push(
    `- text-content: 全局/进程级上游 pi-ai 补丁；配置 textContentCompat=${onOff(config.textContentCompat === true)}；`
    + `autoPatchUpstream=${onOff(config.autoPatchUpstream === true)}；`
    + `补丁状态: ${describePatch(patch)}；不能按会话切换`,
  )
  if (patch !== null && patch !== undefined && typeof patch === 'object') {
    if (typeof patch.file === 'string' && patch.file.length > 0) {
      const flags = []
      if (typeof patch.source === 'string' && patch.source.length > 0) flags.push(`来源: ${patch.source}`)
      flags.push(`版本: ${patch.version ?? '?'}`)
      flags.push(`状态: ${patch.state ?? '?'}`)
      if (typeof patch.origin === 'string' && patch.origin.length > 0) flags.push(`origin=${patch.origin}`)
      if (patch.insideAsar === true) flags.push('位于 .asar 内')
      if (patch.fileWritable === false) flags.push('文件不可写')
      lines.push(`  pi-ai 目标文件: ${patch.file}（${flags.join('; ')}）`)
    } else {
      lines.push('  pi-ai 目标文件: 未找到（可设置 upstreamPiAiFile；详见下方警告）')
    }
    if (patch.runtime !== null && patch.runtime !== undefined && typeof patch.runtime === 'object') {
      if (typeof patch.runtime.file === 'string' && patch.runtime.file.length > 0) {
        const matches = patch.runtime.matchesSelected === true
          ? '是'
          : patch.runtime.matchesSelected === false ? '否' : '未知'
        const runtimeState = typeof patch.runtime.state === 'string' ? `；运行时副本状态: ${patch.runtime.state}` : ''
        lines.push(`  运行时解析: ${patch.runtime.file}（与目标一致: ${matches}${runtimeState}）`)
      } else {
        lines.push(`  运行时解析: 无法验证（${patch.runtime.error ?? 'unknown'}）；文件状态不能证明运行进程已加载该副本`)
      }
    }
    const others = Array.isArray(patch.copies) ? patch.copies.filter((copy) => copy.selected === false) : []
    if (others.length > 0) {
      const rendered = others.map((copy) => `${copy.file} [${copy.state ?? '?'}${copy.version ? `, ${copy.version}` : ''}]`)
      lines.push(`  其他 pi-ai 副本 (${others.length}): ${rendered.join('; ')}`)
    }
    if (Array.isArray(patch.warnings)) {
      for (const warning of patch.warnings) lines.push(`  警告: ${warning}`)
    }
    if (patch.state === 'applied' && patch.modifiedAfterProcessStart === true) {
      lines.push('  提示: 目标文件在本 DSH 进程启动后被修改；若补丁是在启动后写入的，请重启 DSH 再验证。')
    }
  }
  lines.push('使用 /glm-fix help 查看全部用法；未知参数不会改变状态。')
  return lines.join('\n')
}

function allFeaturesConfirmation(value, { config, nonGlm }) {
  const text = `当前会话全部提示类修复已${value ? '开启' : '关闭'}（read-permission, readonly-command, permission-mode；来源: 会话覆盖）。text-content 是全局上游补丁，未改变。`
  return nonGlm ? `${text}\n当前路由非 GLM/智谱，这些提示段在本会话不会生效。` : text
}

function featureConfirmation(feature, value, { config, nonGlm }) {
  if (feature === ALL_FEATURE) return allFeaturesConfirmation(value, { config, nonGlm })
  const fallback = configDefault(feature, config)
  const text = `当前会话 ${feature.id}: ${onOff(value)}（来源: 会话覆盖；配置默认: ${onOff(fallback)}）。`
  return nonGlm ? `${text}当前路由非 GLM/智谱，该提示段在本会话不会生效。` : text
}

/**
 * Build the command handler. `getPatchStatus` is a synchronous read-only
 * callback returning `{ state, origin, version }`.
 */
export function createGlmFixCommandHandler({ config, isGlmRoute, getPatchStatus, getToolNames }) {
  return ({ agent, rawInput }) => {
    const route = currentRoute(agent)
    const glm = route !== null && isGlmRoute(route.provider, config.glmProviderNames)
    const nonGlm = !glm
    const session = agent?.session
    const rawText = typeof rawInput === 'string' ? rawInput.trim() : ''
    const rawTokens = rawText.length === 0 ? [] : rawText.split(/\s+/)
    const tokens = rawTokens.map((token) => token.toLowerCase())

    if (tokens.length === 0 || (tokens.length === 1 && tokens[0] === 'status')) {
      return { kind: 'success', text: buildStatusText({ agent, config, isGlmRoute, getPatchStatus, getToolNames }) }
    }
    if (tokens.length === 1 && tokens[0] === 'help') {
      return { kind: 'success', text: HELP_TEXT }
    }
    if (tokens.length === 1 && tokens[0] === 'reset') {
      clearPromptOverrides(session)
      return {
        kind: 'success',
        text: `已清除当前会话的 /glm-fix 覆盖，恢复配置默认。\n\n${buildStatusText({ agent, config, isGlmRoute, getPatchStatus, getToolNames })}`,
      }
    }
    if (tokens.length === 1 && (tokens[0] === 'on' || tokens[0] === 'off')) {
      const value = tokens[0] === 'on'
      for (const feature of PROMPT_FEATURES) setPromptOverride(session, feature.id, value)
      return { kind: 'success', text: allFeaturesConfirmation(value, { config, nonGlm }) }
    }
    if (tokens.length === 2) {
      const featureId = resolveFeatureToken(rawTokens[0])
      const verb = tokens[1]
      if (featureId !== undefined && (verb === 'on' || verb === 'off')) {
        const value = verb === 'on'
        if (featureId === TEXT_CONTENT_FEATURE) {
          return {
            kind: 'error',
            text: 'text-content 对应进程级上游 pi-ai 补丁（'
              + `${describePatch(getPatchStatus())}），不能用 /glm-fix 按会话开关；本次未修改任何状态或文件。`
              + `当前配置 textContentCompat=${onOff(config.textContentCompat === true)}，autoPatchUpstream=${onOff(config.autoPatchUpstream === true)}。`
              + '全局开关请修改插件配置 textContentCompat 并重载/重启 DSH，或使用 scripts/patch-pi-ai.mjs apply|revert（会备份/还原上游文件）。',
          }
        }
        if (featureId === ALL_FEATURE) {
          for (const feature of PROMPT_FEATURES) setPromptOverride(session, feature.id, value)
          return { kind: 'success', text: allFeaturesConfirmation(value, { config, nonGlm }) }
        }
        if (isPromptFeature(featureId)) {
          setPromptOverride(session, featureId, value)
          const feature = PROMPT_FEATURES.find((candidate) => candidate.id === featureId)
          return { kind: 'success', text: featureConfirmation(feature, value, { config, nonGlm }) }
        }
      }
    }
    return {
      kind: 'error',
      text: `未知的 /glm-fix 参数或用法: ${rawText.length === 0 ? '(空)' : rawTokens.join(' ')}。`
        + '用法见 /glm-fix help；本次未修改任何状态。',
    }
  }
}
