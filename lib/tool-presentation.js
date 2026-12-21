/**
 * Detect how the current model step exposes tools (FR-11).
 *
 * DSH's `AssembleContext` carries the public `toolStep` from
 * `@deepseek-ai/dsh-tools`; `toolStep.declarations` are the root entries the
 * step declares to the model. PTC/Code Mode declares only its program entry
 * (`run_code`) at the top level and exposes the other tools as SDK bindings
 * (`tools.read`, `tools.bash`, ...). Direct presets declare `read`/`bash`
 * themselves.
 *
 * This module only reads those declarations (or, when those are not
 * available, the optional `tools` service's current root entries). It never
 * imports or mutates the PTC registry, a preset, or a tool list.
 */

/** The documented PTC root entry name in DSH 0.3.0-rc.1. */
export const RUN_CODE_ENTRY_NAME = 'run_code'

const DIRECT_MARKERS = Object.freeze(['read', 'bash'])

/**
 * Classify root tool names into `'direct'`, `'ptc'`, or `'unknown'`.
 * A presentation that declares `run_code` without declaring read/bash
 * directly is PTC/Code Mode. Declarations containing read/bash are direct
 * (a hybrid with run_code plus direct tools also keeps direct guidance for
 * the directly declared tools).
 */
export function classifyToolNames(names) {
  if (!Array.isArray(names)) return 'unknown'
  const set = new Set(names.filter((name) => typeof name === 'string'))
  if (set.size === 0) return 'unknown'
  const hasRunCode = set.has(RUN_CODE_ENTRY_NAME)
  const hasDirect = DIRECT_MARKERS.some((name) => set.has(name))
  if (hasRunCode && !hasDirect) return 'ptc'
  if (hasDirect) return 'direct'
  return 'unknown'
}

/**
 * Detect the presentation for one prompt assembly. Prefers the per-step
 * declarations; falls back to the optional tools service for the agent.
 *
 * @param assembly - AssembleContext with optional `toolStep`, `agent`, and `session`.
 * @param ctx - plugin context exposing optional services through `get`.
 * @returns `'direct'`, `'ptc'`, or `'unknown'`.
 */
export function detectToolPresentation(assembly, ctx) {
  const declarations = assembly?.toolStep?.declarations
  if (Array.isArray(declarations)) {
    const presentation = classifyToolNames(declarations.map((definition) => definition?.name))
    if (presentation !== 'unknown') return presentation
  }
  const agent = assembly?.agent
  if (agent !== undefined && ctx !== undefined && typeof ctx.get === 'function') {
    try {
      const toolsService = ctx.get('tools')
      if (toolsService !== undefined && typeof toolsService.getAll === 'function') {
        const entries = toolsService.getAll(agent)
        if (Array.isArray(entries)) {
          const presentation = classifyToolNames(entries.map((definition) => definition?.name))
          if (presentation !== 'unknown') return presentation
        }
      }
    } catch {
      // A missing or unreadable tools service keeps the conditional guidance.
    }
  }
  return 'unknown'
}

/**
 * Read the current root tool names for an Agent through the optional tools
 * service, for `/glm-fix status`. Returns null when the service is absent.
 */
export function toolNamesForAgent(ctx, agent) {
  if (ctx === undefined || typeof ctx.get !== 'function' || agent === undefined || agent === null) return null
  try {
    const toolsService = ctx.get('tools')
    if (toolsService === undefined || typeof toolsService.getAll !== 'function') return null
    const entries = toolsService.getAll(agent)
    if (!Array.isArray(entries)) return null
    return entries
      .map((definition) => definition?.name)
      .filter((name) => typeof name === 'string')
  } catch {
    return null
  }
}

export function presentationLabel(presentation) {
  if (presentation === 'ptc') return 'PTC/Code Mode（顶层仅 run_code；其他工具经 tools.* SDK 绑定）'
  if (presentation === 'direct') return '直接工具模式（read/bash 等可直接调用）'
  return '未知（未读到工具清单或呈现）'
}
