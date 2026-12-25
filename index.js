/**
 * dsh-glm-termux-fix — GLM/Zhipu compatibility layer for the web profile.
 *
 * Two user-visible effects:
 *   1. FR-1: detect, and when explicitly allowed manage, the upstream
 *      `@earendil-works/pi-ai` openai-completions patch that sends text-only
 *      user content as a plain string. The pi-ai converter itself is the only
 *      place that can change this: the `llm/stream` request is frozen and the
 *      `openai-completions` protocol has no compat switch for it. The plugin
 *      therefore reports the patch state honestly and never pretends to apply
 *      it when `autoPatchUpstream` is explicitly off. A fresh install defaults
 *      to applying the patch during activation (with a backup); restart DSH
 *      after a write because a file-level `applied` state does not prove the
 *      already-running process loaded the patched module.
 *   2. FR-2: a `systemPrompt` section, emitted only for GLM/Zhipu routes, that
 *      tells the model to call `read` instead of speculating about permissions.
 *   3. FR-4: a second GLM-only `systemPrompt` section that tells the model to
 *      run explicitly requested read-only diagnostic commands with `bash`
 *      instead of handing them back to the user. It never changes the real
 *      permission or approval policy.
 *   4. FR-6/FR-7: a third GLM-only `systemPrompt` section whose text is
 *      generated from the session's effective sandbox mode and approval
 *      policy. It explains the real permission state and the DSH approval
 *      channels (bash escalation, request_writable_path, safety_ask,
 *      ask_user_question) without changing any of them.
 *   5. FR-8: an optional `/glm-fix` command (when the commands service is
 *      composed) that reports feature state and stores per-session prompt
 *      overrides in process memory. It never appends model messages and never
 *      edits profile files, upstream files, or permission policies.
 *
 * Configuration is validated by `Config`; tunables live in the user's patch
 * layer. Diagnostics never include keys or file contents.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import z from '@deepseek-ai/schemastery'
import {
  applyPiAiPatch,
  diagnosePiAiPatch,
  inspectPiAiPatch,
  resolvePiAiFile,
  revertPiAiPatch,
} from './lib/pi-ai-patch.js'
import { buildPermissionGuidance, readSessionPermissionState } from './lib/permission-guidance.js'
import { effectivePromptFeature } from './lib/session-overrides.js'
import { createGlmFixCommandHandler } from './lib/glm-fix-command.js'
import { detectToolPresentation, toolNamesForAgent } from './lib/tool-presentation.js'
import { readState, resolveStateDir, writeState, writeStatus } from './lib/state.js'
import { installSandboxEscalation } from './lib/sandbox-escalation.js'
import { formatRetryPolicy, readGlmRetryPolicies } from './lib/retry-policy.js'

export const name = 'dsh-glm-termux-fix'

/** Required services: the prompt registry is the only hard dependency. */
export const inject = ['systemPrompt']

export const DEFAULT_READ_PERMISSION_HINT = `## Reading files and permissions

To read a file, call the read tool directly with its path. Reading files, including paths outside the workspace, is not restricted by this session's write, edit, or delete safety rules. Do not answer with "permission denied" or ask for extra permission before attempting the read tool. If the read tool itself returns an error, report that error as written instead of speculating about permissions. This clarification covers reading only; it does not grant write, command, or approval permissions.`

export const DEFAULT_READ_ONLY_COMMAND_HINT = `## Read-only diagnostic commands

When the user explicitly asks you to run a read-only diagnostic command (for example \`git status\` or \`gh run list\`), call the bash tool to execute it when the current session permission allows it, and report the result. Do not paste an executable read-only command into your reply for the user to run instead.

If the current session cannot run a command without an approval, follow the session permission guidance and the tool's own escalation instructions, and wait for the user's decision before retrying. Do not pretend a command ran or claim its output when it did not. Write, edit, delete, and repair actions always follow the session's real approval rules.

If a command fails because of an argument or usage error, read the tool output and correct the command yourself (for example with \`--help\`) instead of handing the failing command back to the user.

When calling bash, pass \`workdir\` only if it is an existing directory; otherwise omit it and prefer absolute paths.`

export const DEFAULT_READ_PERMISSION_HINT_PTC = `## Reading files and permissions (PTC / Code Mode)

This session uses PTC/Code Mode: only the program entry \`run_code\` is directly callable, and \`read\` is an SDK binding inside it. To read a file, issue a top-level \`run_code\` tool call (not plain text) with a program that calls \`tools.read\`, for example:
{"code": "inspect(await tools.read({ file_path: \\"/path/to/file\\" }))", "description": "Read a file"}
Do not write \`tools.read(...)\` as plain text in the reply; it must execute inside the \`run_code\` program. Reading files, including paths outside the workspace, is not restricted by this session's write, edit, or delete safety rules. Do not answer with "permission denied" or ask for extra permission before attempting \`tools.read\`; if that binding returns an error, report it as written. This clarification covers reading only; it does not grant write, command, approval, or top-level tool permissions.`

export const DEFAULT_READ_ONLY_COMMAND_HINT_PTC = `## Read-only diagnostic commands (PTC / Code Mode)

In this session only the program entry \`run_code\` is directly callable; \`bash\` is an SDK binding. When the user explicitly asks you to run a read-only diagnostic command (for example \`git status\` or \`gh run list\`), issue a top-level \`run_code\` tool call whose program calls \`tools.bash\`, for example:
{"code": "inspect(await tools.bash({ description: \\"List failed runs\\", command: \\"gh run list --status failure --limit 10\\" }))", "description": "Run a read-only command"}
Report the result. Do not write \`tools.bash(...)\` as plain text in the reply and do not paste an executable read-only command for the user to run instead.

If the current session cannot run a command without approval, follow the session permission guidance and the real DSH approval rules, and wait for the user's decision before retrying. Do not pretend a command ran or claim its output when it did not. Write, edit, delete, and repair actions always follow the session's real approval rules.

If a command fails because of an argument or usage error, read the tool output and correct the command yourself (for example with \`--help\`) instead of handing the failing command back to the user.

When calling \`tools.bash\`, pass \`workdir\` only if it is an existing directory; otherwise omit it and prefer absolute paths.`

const DEFAULT_READ_PERMISSION_HINT_CONDITIONAL = `## Reading files and permissions

Use the session's actual declared tool list to choose the form: if \`read\` is directly callable, call the \`read\` tool directly with the path; if only a program entry such as \`run_code\` is directly callable, call \`inspect(await tools.read({ file_path: "..." }))\` inside that program. Never emit a top-level call for a tool name that is not in the tool list. Reading files, including paths outside the workspace, is not restricted by this session's write, edit, or delete safety rules. Do not answer with "permission denied" or ask for extra permission before attempting the read path; if it returns an error, report it as written. This clarification covers reading only; it does not grant write, command, or approval permissions.`

const DEFAULT_READ_ONLY_COMMAND_HINT_CONDITIONAL = `## Read-only diagnostic commands

Use the session's actual declared tool list: if \`bash\` is directly callable, call the \`bash\` tool; if only a program entry such as \`run_code\` is directly callable, call \`inspect(await tools.bash({ description, command, ... }))\` inside that program. Never emit a top-level call for a name not in the tool list.

When the user explicitly asks you to run a read-only diagnostic command (for example \`git status\` or \`gh run list\`), execute it through the form above and report the result. Do not paste an executable read-only command into your reply for the user to run instead.

If the current session cannot run a command without approval, follow the session permission guidance and the real DSH approval rules, and wait for the user's decision before retrying. Do not pretend a command ran or claim its output when it did not. Write, edit, delete, and repair actions always follow the session's real approval rules.

If a command fails because of an argument or usage error, read the tool output and correct the command yourself (for example with \`--help\`).

When invoking the command tool or binding, pass \`workdir\` only if it is an existing directory; otherwise omit it and prefer absolute paths.`

const DEFAULT_GLM_PROVIDERS = ['glm', 'zai', 'zhipuai', 'zhipu']
const SECTION_NAME = 'dsh-glm-termux-fix:read-permission'
const SECTION_ORDER = 10500
const READ_ONLY_SECTION_NAME = 'dsh-glm-termux-fix:read-only-commands'
const READ_ONLY_SECTION_ORDER = 10510
const PERMISSION_SECTION_NAME = 'dsh-glm-termux-fix:permission-mode'
const PERMISSION_SECTION_ORDER = 10520

export const Config = z.object({
  textContentCompat: z.boolean().default(true)
    .description('Enable the GLM/Zhipu text-content compatibility layer. The pi-ai patch must be present (legacy manual patch counts) or applied by this plugin.'),
  readPermissionClarification: z.boolean().default(true)
    .description('Emit the GLM reading-permission clarification prompt section on GLM/Zhipu routes.'),
  readPermissionHint: z.string().default(DEFAULT_READ_PERMISSION_HINT)
    .description('Text of the GLM reading-permission clarification section. Set empty to suppress it.'),
  readOnlyCommandExecution: z.boolean().default(true)
    .description('Emit the GLM read-only diagnostic command section on GLM/Zhipu routes. It tells the model to run requested read-only commands with bash instead of handing them to the user.'),
  readOnlyCommandHint: z.string().default(DEFAULT_READ_ONLY_COMMAND_HINT)
    .description('Text of the GLM read-only diagnostic command section. Set empty to suppress it.'),
  readPermissionHintPtc: z.string().default(DEFAULT_READ_PERMISSION_HINT_PTC)
    .description('Text of the reading-permission section when the session uses PTC/Code Mode (run_code + tools.* SDK bindings). Set empty to suppress the PTC variant.'),
  readOnlyCommandHintPtc: z.string().default(DEFAULT_READ_ONLY_COMMAND_HINT_PTC)
    .description('Text of the read-only diagnostic command section when the session uses PTC/Code Mode. Set empty to suppress the PTC variant.'),
  permissionModeGuidance: z.boolean().default(true)
    .description('Emit the GLM permission-mode and approval-channel section. Its core text is generated from the session\'s effective sandbox mode and approval policy; disable it to remove that guidance.'),
  permissionModeHint: z.string().default('')
    .description('Optional extra text appended to the GLM permission-mode section. The mode-aware guidance is always generated; use this for project-specific additions.'),
  permissionModeHintPtc: z.string().default('')
    .description('Optional extra text appended to the permission-mode section in PTC/Code Mode. The mode-aware PTC guidance is always generated; use this for project-specific additions.'),
  diagnostics: z.boolean().default(true)
    .description('Write activation and patch-state diagnostics to the DSH log. Warnings about a missing or unrecognized patch remain visible.'),
  autoPatchUpstream: z.boolean().default(true)
    .description('Apply the pi-ai patch automatically on activation when textContentCompat is on (and restore the original when textContentCompat is off). Defaults to on for new installs; set false to opt out. A pristine backup is written before the first change; restart DSH after a write.'),
  sandboxEscalation: z.boolean().default(true)
    .description('For GLM/Zhipu bash/pwsh calls that fail with SANDBOX_UNAVAILABLE in a restricted mode with approval ask, retry once through the existing one-time danger-full-access approval. Never auto-approves; does nothing when approval is never or state is unknown.'),
  upstreamPiAiFile: z.string().default('')
    .description('Optional explicit path to the installed pi-ai dist/api/openai-completions.js. Empty auto-detects from the running DSH installation.'),
  glmProviderNames: z.array(z.string()).default([...DEFAULT_GLM_PROVIDERS])
    .description('Provider route names that receive the GLM clarification section. Route names containing "glm" or "zhipu" also match.'),
})

let packageVersion = '0.0.0'
try {
  packageVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
} catch {
  // Diagnostics only.
}

function readDshVersion() {
  const installDir = process.env.DSH_INSTALL_DIR
  if (typeof installDir === 'string' && installDir.trim().length > 0) {
    try {
      const version = JSON.parse(readFileSync(join(installDir.trim(), 'package.json'), 'utf8')).version
      if (typeof version === 'string') return version
    } catch {
      // Fall through to the running entry point.
    }
  }
  const entry = process.argv[1]
  if (typeof entry === 'string' && entry.length > 0) {
    const entryDir = dirname(resolve(entry))
    for (const candidate of [join(entryDir, 'package.json'), join(entryDir, '..', 'package.json')]) {
      try {
        const pkg = JSON.parse(readFileSync(candidate, 'utf8'))
        if (typeof pkg.name === 'string' && pkg.name.includes('dsh') && typeof pkg.version === 'string') {
          return pkg.version
        }
      } catch {
        // Try the next candidate.
      }
    }
  }
  return null
}

function detectProfile() {
  if (typeof process.env.DSH_PROFILE === 'string' && process.env.DSH_PROFILE.trim().length > 0) {
    return process.env.DSH_PROFILE.trim()
  }
  // `dsh <profile> ...` reaches the worker as argv[2]; flags are not profile names.
  const candidate = process.argv[2]
  return typeof candidate === 'string' && candidate.length > 0 && !candidate.startsWith('-')
    ? candidate
    : null
}

function resolveConfig(raw) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    textContentCompat: input.textContentCompat !== false,
    readPermissionClarification: input.readPermissionClarification !== false,
    readPermissionHint: typeof input.readPermissionHint === 'string'
      ? input.readPermissionHint
      : DEFAULT_READ_PERMISSION_HINT,
    readOnlyCommandExecution: input.readOnlyCommandExecution !== false,
    readOnlyCommandHint: typeof input.readOnlyCommandHint === 'string'
      ? input.readOnlyCommandHint
      : DEFAULT_READ_ONLY_COMMAND_HINT,
    readPermissionHintPtc: typeof input.readPermissionHintPtc === 'string'
      ? input.readPermissionHintPtc
      : DEFAULT_READ_PERMISSION_HINT_PTC,
    readOnlyCommandHintPtc: typeof input.readOnlyCommandHintPtc === 'string'
      ? input.readOnlyCommandHintPtc
      : DEFAULT_READ_ONLY_COMMAND_HINT_PTC,
    permissionModeGuidance: input.permissionModeGuidance !== false,
    permissionModeHint: typeof input.permissionModeHint === 'string' ? input.permissionModeHint : '',
    permissionModeHintPtc: typeof input.permissionModeHintPtc === 'string' ? input.permissionModeHintPtc : '',
    diagnostics: input.diagnostics !== false,
    autoPatchUpstream: input.autoPatchUpstream !== false,
    sandboxEscalation: input.sandboxEscalation !== false,
    upstreamPiAiFile: typeof input.upstreamPiAiFile === 'string' ? input.upstreamPiAiFile : '',
    glmProviderNames: Array.isArray(input.glmProviderNames)
      ? input.glmProviderNames.filter((entry) => typeof entry === 'string' && entry.length > 0)
      : [...DEFAULT_GLM_PROVIDERS],
  }
}

function isGlmRoute(provider, names) {
  if (typeof provider !== 'string' || provider.length === 0) return false
  const lowered = provider.toLowerCase()
  return names.some((entry) => entry.toLowerCase() === lowered)
    || lowered.includes('glm')
    || lowered.includes('zhipu')
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig)
  const stateDir = resolveStateDir()
  const scriptPath = fileURLToPath(new URL('./scripts/patch-pi-ai.mjs', import.meta.url))
  const logInfo = (message) => {
    if (config.diagnostics) ctx.logger.info(message)
  }
  const logWarn = (message) => {
    ctx.logger.warn(message)
  }
  const status = {
    plugin: {
      name,
      version: packageVersion,
      activatedAt: new Date().toISOString(),
    },
    dsh: {
      version: readDshVersion(),
      profile: detectProfile(),
    },
    config: {
      textContentCompat: config.textContentCompat,
      readPermissionClarification: config.readPermissionClarification,
      customReadPermissionHint: config.readPermissionHint !== DEFAULT_READ_PERMISSION_HINT,
      readOnlyCommandExecution: config.readOnlyCommandExecution,
      customReadOnlyCommandHint: config.readOnlyCommandHint !== DEFAULT_READ_ONLY_COMMAND_HINT,
      customReadPermissionHintPtc: config.readPermissionHintPtc !== DEFAULT_READ_PERMISSION_HINT_PTC,
      customReadOnlyCommandHintPtc: config.readOnlyCommandHintPtc !== DEFAULT_READ_ONLY_COMMAND_HINT_PTC,
      permissionModeGuidance: config.permissionModeGuidance,
      customPermissionModeHint: config.permissionModeHint.trim().length > 0,
      customPermissionModeHintPtc: config.permissionModeHintPtc.trim().length > 0,
      diagnostics: config.diagnostics,
      autoPatchUpstream: config.autoPatchUpstream,
      sandboxEscalation: config.sandboxEscalation,
      glmProviderNames: config.glmProviderNames,
    },
    patch: null,
    sandboxEscalation: null,
    retryPolicy: null,
    promptSection: {
      name: SECTION_NAME,
      order: SECTION_ORDER,
      registered: true,
    },
    readOnlyCommandSection: {
      name: READ_ONLY_SECTION_NAME,
      order: READ_ONLY_SECTION_ORDER,
      registered: true,
    },
    permissionSection: {
      name: PERMISSION_SECTION_NAME,
      order: PERMISSION_SECTION_ORDER,
      registered: true,
    },
    command: {
      name: 'glm-fix',
      registered: false,
    },
  }

  // FR-2: register the GLM-only reading-permission clarification. The text
  // provider is evaluated for each assembly with the captured step selection,
  // and returns '' for every other route so those prompts stay unchanged.
  ctx.effect(() => ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: SECTION_ORDER,
    interpolate: false,
    text: (assembly) => {
      const session = assembly?.agent?.session ?? assembly?.session
      if (!effectivePromptFeature(session, 'read-permission', config.readPermissionClarification)) return ''
      const selection = assembly?.modelSelection
        ?? assembly?.agent?.model?.current?.()
      if (!isGlmRoute(selection?.provider, config.glmProviderNames)) return ''
      const presentation = detectToolPresentation(assembly, ctx)
      if (presentation === 'ptc') return config.readPermissionHintPtc
      if (presentation === 'direct') return config.readPermissionHint
      return DEFAULT_READ_PERMISSION_HINT_CONDITIONAL
    },
  }), 'dsh-glm-termux-fix: read-permission clarification')

  // FR-4: register the GLM-only read-only diagnostic command clarification.
  // This is prompt guidance only: no tool policy, guard, or approval mode is
  // changed, and write/edit/delete/repair actions keep their real approval.
  ctx.effect(() => ctx.systemPrompt.section({
    name: READ_ONLY_SECTION_NAME,
    order: READ_ONLY_SECTION_ORDER,
    interpolate: false,
    text: (assembly) => {
      const session = assembly?.agent?.session ?? assembly?.session
      if (!effectivePromptFeature(session, 'readonly-command', config.readOnlyCommandExecution)) return ''
      const selection = assembly?.modelSelection
        ?? assembly?.agent?.model?.current?.()
      if (!isGlmRoute(selection?.provider, config.glmProviderNames)) return ''
      const presentation = detectToolPresentation(assembly, ctx)
      if (presentation === 'ptc') return config.readOnlyCommandHintPtc
      if (presentation === 'direct') return config.readOnlyCommandHint
      return DEFAULT_READ_ONLY_COMMAND_HINT_CONDITIONAL
    },
  }), 'dsh-glm-termux-fix: read-only command clarification')

  // FR-6/FR-7: emit mode- and approval-aware guidance only on GLM/Zhipu
  // routes. The state is read from DSH's public services at assembly time;
  // this section never changes the session's permission preset or policy.
  ctx.effect(() => ctx.systemPrompt.section({
    name: PERMISSION_SECTION_NAME,
    order: PERMISSION_SECTION_ORDER,
    interpolate: false,
    text: (assembly) => {
      const session = assembly?.agent?.session ?? assembly?.session
      if (!effectivePromptFeature(session, 'permission-mode', config.permissionModeGuidance)) return ''
      const selection = assembly?.modelSelection
        ?? assembly?.agent?.model?.current?.()
      if (!isGlmRoute(selection?.provider, config.glmProviderNames)) return ''
      const state = readSessionPermissionState(ctx, session)
      const presentation = detectToolPresentation(assembly, ctx)
      const guidance = buildPermissionGuidance(state.mode, state.approval, presentation)
      const extraSource = presentation === 'ptc'
        ? config.permissionModeHintPtc
        : presentation === 'direct' ? config.permissionModeHint : ''
      const extra = extraSource.trim()
      return extra.length > 0 ? `${guidance}\n\n${extra}` : guidance
    },
  }), 'dsh-glm-termux-fix: permission-mode guidance')

  // FR-1: inspect the installed pi-ai converter and reconcile only when the
  // user explicitly allowed automatic upstream modification.
  const previousState = readState(stateDir) ?? {}
  let patchState = 'not-found'
  let patchOrigin = null
  let resolvedFile = null
  let resolvedVersion = null
  let backupPathForState = previousState.backupPath ?? null
  let patchTouchedInThisProcess = false
  try {
    const resolved = resolvePiAiFile({ file: config.upstreamPiAiFile, stateDir })
    resolvedFile = resolved.file
    resolvedVersion = resolved.version
    if (resolved.file === null) {
      logWarn(
        'dsh-glm-termux-fix: could not locate @earendil-works/pi-ai '
        + `(tried ${resolved.tried.map((entry) => `${entry.source}:${entry.path}`).join(', ') || 'nothing'}). `
        + 'Set upstreamPiAiFile in cordis.patch.yml to the installed dist/api/openai-completions.js.',
      )
      patchState = 'not-found'
    } else {
      let info = inspectPiAiPatch(resolved.file)
      if (config.textContentCompat) {
        if (info.state === 'applied') {
          logInfo(
            `dsh-glm-termux-fix: GLM text-content compat active `
            + `(pi-ai ${resolved.version ?? 'unknown'}, patch origin=${info.origin}, file=${resolved.file})`,
          )
        } else if (info.state === 'missing') {
          if (config.autoPatchUpstream) {
            const result = applyPiAiPatch(resolved.file, { stateDir, version: resolved.version })
            info = inspectPiAiPatch(resolved.file)
            if (result.changed) {
              backupPathForState = result.backupPath ?? backupPathForState
              patchTouchedInThisProcess = true
              logInfo(
                `dsh-glm-termux-fix: applied pi-ai text-content patch `
                + `(pi-ai ${resolved.version ?? 'unknown'}, backup=${result.backupPath ?? 'none'}). `
                + 'This is a global upstream file change; restart DSH before relying on it in the running process',
              )
            } else {
              logWarn(
                `dsh-glm-termux-fix: could not apply the pi-ai patch (${result.error ?? result.state}); `
                + 'the file was left unchanged. Run the patch CLI for details.',
              )
            }
          } else {
            logWarn(
              'dsh-glm-termux-fix: GLM text-content compat is requested but the pi-ai patch is absent. '
              + `Run "node ${scriptPath} apply" (or set autoPatchUpstream: true), then restart DSH.`,
            )
          }
        } else {
          logWarn(
            `dsh-glm-termux-fix: pi-ai ${resolved.version ?? 'unknown'} at ${resolved.file} `
            + 'has an unrecognized layout; the file was not modified. Update the plugin or apply the patch manually.',
          )
        }
      } else if (info.state === 'applied') {
        if (config.autoPatchUpstream) {
          const result = revertPiAiPatch(resolved.file, {
            stateDir,
            backupPath: previousState.backupPath,
          })
          info = inspectPiAiPatch(resolved.file)
          if (result.changed) {
            backupPathForState = result.backupPath ?? backupPathForState
            patchTouchedInThisProcess = true
            logInfo(
              'dsh-glm-termux-fix: textContentCompat is off; restored the original pi-ai user branch '
              + '(global upstream change; restart DSH before relying on it in the running process)',
            )
          } else {
            logWarn(
              `dsh-glm-termux-fix: could not revert the pi-ai patch (${result.error ?? result.state}); `
              + 'the file was left unchanged.',
            )
          }
        } else {
          logWarn(
            `dsh-glm-termux-fix: textContentCompat is off but the pi-ai patch is still present at ${resolved.file}. `
            + `Run "node ${scriptPath} revert" or set autoPatchUpstream: true, then restart DSH.`,
          )
        }
      } else {
        logInfo('dsh-glm-termux-fix: textContentCompat is off and no pi-ai patch is present')
      }
      patchState = info.state
      patchOrigin = info.origin
    }
  } catch (error) {
    patchState = 'error'
    logWarn(`dsh-glm-termux-fix: pi-ai patch management failed: ${errorText(error)}`)
  }

  let activationDiagnostics = null
  try {
    activationDiagnostics = diagnosePiAiPatch({
      file: config.upstreamPiAiFile,
      stateDir,
      expectApplied: config.textContentCompat,
      autoPatchUpstream: config.autoPatchUpstream,
    })
  } catch (error) {
    logWarn(`dsh-glm-termux-fix: pi-ai diagnostics failed: ${errorText(error)}`)
  }
  const activationWarnings = [...(activationDiagnostics?.warnings ?? [])]
  if (patchTouchedInThisProcess && !activationWarnings.some((warning) => /restart DSH/i.test(warning))) {
    activationWarnings.push('This process wrote the pi-ai patch; restart DSH before relying on it in the running process.')
  }
  status.patch = {
    state: patchState,
    origin: patchOrigin,
    file: resolvedFile,
    piAiVersion: resolvedVersion,
    autoPatchUpstream: config.autoPatchUpstream,
    backupPath: backupPathForState,
    source: activationDiagnostics?.target?.source ?? null,
    runtime: activationDiagnostics?.runtime ?? null,
    copies: activationDiagnostics?.copies ?? [],
    warnings: activationWarnings,
    modifiedAfterProcessStart: activationDiagnostics?.target?.modifiedAfterProcessStart === true || patchTouchedInThisProcess,
    restartRequired: activationDiagnostics?.target?.modifiedAfterProcessStart === true || patchTouchedInThisProcess,
  }
  if (activationDiagnostics !== null) {
    for (const warning of activationWarnings) {
      logWarn(`dsh-glm-termux-fix: pi-ai diagnostic: ${warning}`)
    }
  }

  // FR-8: read-only callback used by /glm-fix status. It reports the file's
  // current patch state without changing the upstream file or profile.
  const getPatchStatus = () => {
    try {
      const diagnostics = diagnosePiAiPatch({
        file: config.upstreamPiAiFile,
        stateDir,
        expectApplied: config.textContentCompat,
        autoPatchUpstream: config.autoPatchUpstream,
      })
      const target = diagnostics.target
      return {
        state: target.state,
        origin: target.origin,
        version: target.version,
        file: target.file,
        source: target.source,
        insideAsar: target.insideAsar,
        fileWritable: target.fileWritable,
        modifiedAfterProcessStart: target.modifiedAfterProcessStart === true || patchTouchedInThisProcess,
        restartRequired: target.modifiedAfterProcessStart === true || patchTouchedInThisProcess,
        runtime: diagnostics.runtime,
        copies: diagnostics.copies,
        warnings: diagnostics.warnings,
        tried: diagnostics.tried,
        autoPatchUpstream: config.autoPatchUpstream,
        textContentCompat: config.textContentCompat,
      }
    } catch (error) {
      return {
        state: 'error',
        origin: null,
        version: null,
        file: null,
        source: null,
        runtime: null,
        copies: [],
        warnings: [`pi-ai diagnostics failed: ${errorText(error)}`],
        tried: [],
        autoPatchUpstream: config.autoPatchUpstream,
        textContentCompat: config.textContentCompat,
      }
    }
  }

  const diagnosticNote = (diagnostics) => {
    if (diagnostics === null || diagnostics === undefined || !Array.isArray(diagnostics.warnings) || diagnostics.warnings.length === 0) {
      return ''
    }
    return `\n诊断: ${diagnostics.warnings.join('; ')}`
  }

  const refreshPatchStateAndStatus = (backupPath) => {
    const diagnostics = diagnosePiAiPatch({
      file: config.upstreamPiAiFile,
      stateDir,
      expectApplied: config.textContentCompat,
      autoPatchUpstream: config.autoPatchUpstream,
    })
    const target = diagnostics.target
    try {
      const current = readState(stateDir) ?? previousState
      writeState(stateDir, {
        ...current,
        pluginVersion: packageVersion,
        updatedAt: new Date().toISOString(),
        lastFile: target.file ?? current.lastFile ?? null,
        piAiVersion: target.version ?? current.piAiVersion ?? null,
        patchState: target.state,
        patchOrigin: target.origin,
        appliedByPlugin: target.state === 'applied' && target.origin === 'plugin',
        backupPath: backupPath ?? current.backupPath ?? null,
      })
    } catch (error) {
      logWarn(`dsh-glm-termux-fix: could not update patch state after /glm-fix: ${errorText(error)}`)
    }
    status.patch = {
      state: target.state,
      origin: target.origin,
      file: target.file,
      piAiVersion: target.version,
      autoPatchUpstream: config.autoPatchUpstream,
      backupPath: backupPath ?? status.patch?.backupPath ?? previousState.backupPath ?? null,
      source: target.source,
      runtime: diagnostics.runtime,
      copies: diagnostics.copies,
      warnings: diagnostics.warnings,
      modifiedAfterProcessStart: diagnostics.target.modifiedAfterProcessStart === true || patchTouchedInThisProcess,
      restartRequired: diagnostics.target.modifiedAfterProcessStart === true || patchTouchedInThisProcess,
    }
    try {
      writeStatus(stateDir, status)
    } catch (error) {
      logWarn(`dsh-glm-termux-fix: could not update status after /glm-fix: ${errorText(error)}`)
    }
    return diagnostics
  }

  const blockedGlobalPatchReason = (diagnostics, action) => {
    const target = diagnostics.target
    if (target.file === null) {
      return {
        kind: 'error',
        text: `无法定位 @earendil-works/pi-ai，未执行全局 ${action}。可设置 upstreamPiAiFile。${diagnosticNote(diagnostics)}`,
      }
    }
    if (target.insideAsar) {
      return {
        kind: 'error',
        text: `目标 pi-ai 位于 .asar 归档内（${target.file}）；全局 ${action} 拒绝写入，文件保持不变。${diagnosticNote(diagnostics)}`,
      }
    }
    if (target.fileWritable === false) {
      return {
        kind: 'error',
        text: `目标 pi-ai 不可写（${target.file}）；全局 ${action} 拒绝写入，文件保持不变。${diagnosticNote(diagnostics)}`,
      }
    }
    if (target.state === 'unsupported') {
      return {
        kind: 'error',
        text: `pi-ai 布局无法识别（${target.file}）；文件保持不变。${diagnosticNote(diagnostics)}`,
      }
    }
    return null
  }

  const applyGlobalTextContentPatch = () => {
    let diagnostics = diagnosePiAiPatch({
      file: config.upstreamPiAiFile,
      stateDir,
      expectApplied: true,
      autoPatchUpstream: config.autoPatchUpstream,
    })
    const target = diagnostics.target
    if (target.file !== null && target.state === 'applied') {
      return {
        kind: 'success',
        text: `pi-ai 补丁已全局应用（${target.file}，origin=${target.origin ?? 'unknown'}）；本次未修改文件。`
          + `这是全局上游文件操作，影响所有使用该 pi-ai 的会话，不是会话级切换。`
          + `文件状态不能证明当前 DSH 进程已加载该副本；如补丁是在本进程启动后写入的，请重启 DSH 后再验证（不会自动重启）。`
          + diagnosticNote(diagnostics),
      }
    }
    const blocked = blockedGlobalPatchReason(diagnostics, 'apply')
    if (blocked !== null) return blocked
    if (target.state !== 'missing') {
      return {
        kind: 'error',
        text: `pi-ai 补丁状态为 ${target.state}，未执行 apply。${diagnosticNote(diagnostics)}`,
      }
    }
    let result
    try {
      result = applyPiAiPatch(target.file, { stateDir, version: target.version })
    } catch (error) {
      result = { changed: false, error: errorText(error), state: 'error' }
    }
    if (!result.changed) {
      diagnostics = diagnosePiAiPatch({
        file: config.upstreamPiAiFile,
        stateDir,
        expectApplied: true,
        autoPatchUpstream: config.autoPatchUpstream,
      })
      return {
        kind: 'error',
        text: `全局 pi-ai 补丁应用失败：${result.error ?? result.state}；文件保持不变或已由原有保护回滚。`
          + diagnosticNote(diagnostics),
      }
    }
    patchTouchedInThisProcess = true
    diagnostics = refreshPatchStateAndStatus(result.backupPath)
    return {
      kind: 'success',
      text: `已全局应用 pi-ai 补丁（${target.file}，pi-ai ${target.version ?? 'unknown'}；备份: ${result.backupPath ?? 'none'}）。`
        + `这是全局上游文件操作，影响所有使用该 pi-ai 的会话，不是按会话切换。`
        + `补丁在本次 DSH 进程运行期间写入，当前进程可能仍加载旧模块；请重启 DSH 后再验证（不会自动重启）。`
        + diagnosticNote(diagnostics),
    }
  }

  const revertGlobalTextContentPatch = () => {
    let diagnostics = diagnosePiAiPatch({
      file: config.upstreamPiAiFile,
      stateDir,
      expectApplied: true,
      autoPatchUpstream: config.autoPatchUpstream,
    })
    const target = diagnostics.target
    if (target.file === null) {
      return {
        kind: 'error',
        text: `无法定位 @earendil-works/pi-ai，未执行全局 revert。可设置 upstreamPiAiFile。${diagnosticNote(diagnostics)}`,
      }
    }
    if (target.state === 'unsupported') {
      return {
        kind: 'error',
        text: `pi-ai 布局无法识别（${target.file}）；文件保持不变。${diagnosticNote(diagnostics)}`,
      }
    }
    if (target.state !== 'applied') {
      return {
        kind: 'success',
        text: `pi-ai 补丁当前未应用（状态 ${target.state}），无需全局回退；本次未修改文件。${diagnosticNote(diagnostics)}`,
      }
    }
    const blocked = blockedGlobalPatchReason(diagnostics, 'revert')
    if (blocked !== null) return blocked
    const currentState = readState(stateDir) ?? {}
    let result
    try {
      result = revertPiAiPatch(target.file, {
        stateDir,
        backupPath: currentState.backupPath ?? previousState.backupPath,
      })
    } catch (error) {
      result = { changed: false, error: errorText(error), state: 'error' }
    }
    if (!result.changed) {
      diagnostics = diagnosePiAiPatch({
        file: config.upstreamPiAiFile,
        stateDir,
        expectApplied: true,
        autoPatchUpstream: config.autoPatchUpstream,
      })
      return {
        kind: 'error',
        text: `全局 pi-ai 补丁回退失败：${result.error ?? result.state}；文件保持不变或已由原有保护回滚。`
          + diagnosticNote(diagnostics),
      }
    }
    patchTouchedInThisProcess = true
    diagnostics = refreshPatchStateAndStatus(result.backupPath)
    return {
      kind: 'success',
      text: `已全局回退 pi-ai 补丁（${target.file}，pi-ai ${target.version ?? 'unknown'}；备份/原始文件记录: ${result.backupPath ?? 'none'}）。`
        + `这是全局上游文件操作，影响所有使用该 pi-ai 的会话，不是按会话切换。`
        + `原文件在本次 DSH 进程运行期间恢复，当前进程可能仍加载旧模块；请重启 DSH 后再验证（不会自动重启）。`
        + diagnosticNote(diagnostics),
    }
  }

  // FR-17: wrap agent-scoped bash/pwsh definitions so a GLM restricted-mode
  // SANDBOX_UNAVAILABLE can enter the existing one-time danger-full-access
  // approval instead of silently stopping. The wrapper delegates unchanged
  // unless approval is ask, the mode is restricted, and the failure is
  // SANDBOX_UNAVAILABLE; it never grants approval itself.
  const sandboxEscalationState = {
    enabled: config.sandboxEscalation,
    wrappedAgents: 0,
    wrappedTools: [],
    errors: [],
  }
  status.sandboxEscalation = sandboxEscalationState
  if (config.sandboxEscalation) {
    try {
      installSandboxEscalation({
        ctx,
        isGlmRoute: (provider) => isGlmRoute(provider, config.glmProviderNames),
        state: sandboxEscalationState,
        logWarn,
        onStateChange: (state) => {
          status.sandboxEscalation = state
          try {
            writeStatus(stateDir, status)
          } catch (error) {
            logWarn(`dsh-glm-termux-fix: could not update sandbox escalation status: ${errorText(error)}`)
          }
        },
      })
      if (config.diagnostics) {
        logInfo(`dsh-glm-termux-fix: sandbox escalation wrappers active on ${sandboxEscalationState.wrappedAgents} agent(s)`)
      }
    } catch (error) {
      sandboxEscalationState.errors.push(errorText(error))
      logWarn(`dsh-glm-termux-fix: could not install sandbox escalation wrappers: ${errorText(error)}`)
    }
  }

  // FR-16: provider retryPolicy belongs to llm-pi-ai.providers.<route>, not to
  // this plugin. Diagnose the resolved policy but never edit profile settings.
  const retryPolicyState = readGlmRetryPolicies(ctx, config.glmProviderNames)
  status.retryPolicy = retryPolicyState
  if (config.diagnostics) {
    for (const route of retryPolicyState.routes) {
      logInfo(`dsh-glm-termux-fix: GLM retry policy ${formatRetryPolicy(route)}`)
    }
  }
  for (const warning of retryPolicyState.warnings) {
    logWarn(`dsh-glm-termux-fix: ${warning}`)
  }

  // Register /glm-fix only when this composition has the optional commands
  // service; profiles without it keep all prompt and patch features.
  ctx.inject(['commands'], (commandCtx) => {
    commandCtx.effect(() => commandCtx.commands.register({
      name: 'glm-fix',
      description: 'Show or change GLM fix prompt features for this session, or explicitly manage the global pi-ai patch',
      input: { hint: '[status|on|off|reset|help|<feature> on|off|text-content apply|revert]' },
      handler: createGlmFixCommandHandler({
        config,
        isGlmRoute,
        getPatchStatus,
        getToolNames: (agent) => toolNamesForAgent(ctx, agent),
        applyTextContentPatch: applyGlobalTextContentPatch,
        revertTextContentPatch: revertGlobalTextContentPatch,
        getSandboxEscalation: () => ({
          ...sandboxEscalationState,
          wrappedTools: [...sandboxEscalationState.wrappedTools],
          errors: [...sandboxEscalationState.errors],
        }),
        getRetryPolicyStatus: () => readGlmRetryPolicies(ctx, config.glmProviderNames),
      }),
    }), 'dsh-glm-termux-fix: /glm-fix command')
    status.command = { name: 'glm-fix', registered: true }
    logInfo('dsh-glm-termux-fix: /glm-fix command registered')
    try {
      writeStatus(stateDir, status)
    } catch (error) {
      logWarn(`dsh-glm-termux-fix: could not update command status: ${errorText(error)}`)
    }
  })

  // Record plugin-owned state for diagnostics and rollback. This is not part
  // of the session log and contains no keys or file contents.
  try {
    writeState(stateDir, {
      ...previousState,
      pluginVersion: packageVersion,
      updatedAt: new Date().toISOString(),
      lastFile: resolvedFile ?? previousState.lastFile ?? null,
      piAiVersion: resolvedVersion ?? previousState.piAiVersion ?? null,
      patchState,
      patchOrigin,
      appliedByPlugin: patchState === 'applied' && patchOrigin === 'plugin',
      backupPath: backupPathForState,
    })
    writeStatus(stateDir, status)
    if (config.diagnostics) {
      logInfo(`dsh-glm-termux-fix: status written to ${join(stateDir, 'status.json')}`)
    }
  } catch (error) {
    logWarn(`dsh-glm-termux-fix: could not write plugin state/status: ${errorText(error)}`)
  }

  if (config.diagnostics) {
    logInfo(
      `dsh-glm-termux-fix ${packageVersion} activated (compat=${config.textContentCompat ? 'on' : 'off'}, `
      + `readClarification=${config.readPermissionClarification ? 'on' : 'off'}, `
      + `readOnlyCommands=${config.readOnlyCommandExecution ? 'on' : 'off'}, `
      + `permissionGuidance=${config.permissionModeGuidance ? 'on' : 'off'}, `
      + `autoPatchUpstream=${config.autoPatchUpstream ? 'on' : 'off'}, `
      + `glmProviders=${config.glmProviderNames.join(',') || 'none'})`,
    )
  }
}
