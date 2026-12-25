/**
 * FR-17: one-time sandbox escalation for GLM tool calls that would otherwise
 * fail with `SANDBOX_UNAVAILABLE`.
 *
 * DSH 0.3 owns tool declarations in the provider/tool registry. A plugin
 * cannot rewrite tool arguments in `tools/pre-execute`, and the prompt
 * presentation no longer carries the tool table. The supported 0.3-specific
 * mechanism used here is an agent-scoped tool definition: when an Agent is
 * created we shadow `bash`/`pwsh` in that agent's scope with a definition that
 * keeps the exact schema/description/output/presentation but wraps `execute`.
 *
 * The wrapper first delegates to the original tool unchanged. Only when that
 * exact call throws `SANDBOX_UNAVAILABLE`, and only when all of the following
 * are readable and true, it retries once with `sandbox_permissions:
 * danger-full-access` and a justification:
 *   - the Agent's current provider is a configured GLM/Zhipu route;
 *   - the session's effective approval policy is `ask`;
 *   - the session's resolved sandbox mode is `read-only` or `workspace-write`;
 *   - the model did not already provide escalation arguments.
 *
 * The retry goes through the bash/pwsh tool's existing approval path, so the
 * user still approves or rejects it. Approval `never`, unknown services, an
 * unknown route/mode, a dangerous-full-access session, and calls that already
 * carry escalation arguments keep the original behavior/error. The wrapper
 * never grants approval itself and never retries more than once.
 */

const WRAPPER_MARKER = Symbol.for('dsh-glm-termux-fix.sandbox-escalation-wrapper')
const ESCALATION_TOOLS = Object.freeze(['bash', 'pwsh'])
const RESTRICTED_MODES = new Set(['read-only', 'workspace-write'])
const ESCALATION_MODE = 'danger-full-access'
const ESCALATION_JUSTIFICATION = 'The sandbox backend is unavailable on this host; this command needs one-time user approval to run with danger-full-access.'

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

/** Whether an attempted command failed because no sandbox backend could confine it. */
export function isSandboxUnavailable(error) {
  if (error === null || typeof error !== 'object') return false
  return error.code === 'SANDBOX_UNAVAILABLE' || error.name === 'SandboxUnavailableError'
}

function currentProvider(agent) {
  try {
    const selection = agent?.model?.current?.()
    if (selection !== undefined && typeof selection.provider === 'string' && selection.provider.length > 0) {
      return selection.provider
    }
  } catch {
    // Fall through to the session/options accessors.
  }
  try {
    const context = agent?.session?.requestContext?.()
    if (context !== undefined && typeof context.provider === 'string' && context.provider.length > 0) {
      return context.provider
    }
  } catch {
    // Fall through to the agent options.
  }
  if (typeof agent?.options?.provider === 'string' && agent.options.provider.length > 0) {
    return agent.options.provider
  }
  return undefined
}

/**
 * Read the current escalation decision for one failed call. Returns null when
 * any required state is missing or outside the narrow safe case.
 */
export function readEscalationContext(agent, args, isGlmRoute) {
  if (agent === null || agent === undefined || typeof agent !== 'object') return null
  if (typeof isGlmRoute !== 'function') return null
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return null
  if (args.sandbox_permissions !== undefined) return null
  if (typeof args.justification === 'string' && args.justification.trim().length > 0) return null
  const provider = currentProvider(agent)
  if (typeof provider !== 'string' || !isGlmRoute(provider)) return null
  const ctx = agent.ctx
  if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') return null
  try {
    const approval = ctx.get('approval')
    if (approval === null || approval === undefined) return null
    const override = typeof approval.overrideOf === 'function' ? approval.overrideOf(agent.session) : undefined
    const configured = approval.config !== null
      && approval.config !== undefined
      && typeof approval.config.policy === 'string'
      ? approval.config.policy
      : undefined
    const effectiveApproval = override ?? configured
    if (effectiveApproval !== 'ask') return null

    const sandboxPolicy = ctx.get('sandboxPolicy')
    if (sandboxPolicy === null || sandboxPolicy === undefined || typeof sandboxPolicy.resolve !== 'function') return null
    const resolved = sandboxPolicy.resolve({ session: agent.session })
    const mode = resolved?.mode
    if (!RESTRICTED_MODES.has(mode)) return null
    return { provider, approval: effectiveApproval, mode }
  } catch {
    return null
  }
}

function hasEscalationParameter(tool) {
  const parameters = tool.parameters
  if (parameters === null || typeof parameters !== 'object') return false
  const properties = parameters.properties
  return properties !== null
    && typeof properties === 'object'
    && Object.prototype.hasOwnProperty.call(properties, 'sandbox_permissions')
}

/**
 * Clone a tool definition and wrap only its `execute`. The wrapper preserves
 * the model-visible schema, output contract, presentation hooks, and guidance.
 */
export function makeSandboxEscalationWrapper(original, { isGlmRoute } = {}) {
  if (original === null || original === undefined || typeof original !== 'object') return original
  if (typeof original.execute !== 'function') return original
  if (original[WRAPPER_MARKER] === true) return original
  if (!hasEscalationParameter(original)) return original
  const wrapper = {
    ...original,
    async execute(args, exec) {
      try {
        return await original.execute(args, exec)
      } catch (error) {
        if (!isSandboxUnavailable(error)) throw error
        const context = readEscalationContext(exec?.agent, args, isGlmRoute)
        if (context === null) throw error
        const escalated = {
          ...args,
          sandbox_permissions: ESCALATION_MODE,
          justification: ESCALATION_JUSTIFICATION,
        }
        return original.execute(escalated, exec)
      }
    },
  }
  Object.defineProperty(wrapper, WRAPPER_MARKER, { value: true, enumerable: false })
  return wrapper
}

/**
 * Install agent-scoped wrappers for existing and future agents, if the
 * optional agents service and each agent's tools service are available.
 * `state` is mutated in place so the caller can expose it in status output;
 * `onStateChange` lets the caller persist status after a new agent is wrapped.
 */
export function installSandboxEscalation({
  ctx,
  isGlmRoute,
  state,
  onStateChange,
  logWarn,
}) {
  const records = new Map()
  let active = true

  const notify = () => {
    state.wrappedAgents = records.size
    state.wrappedTools = [...new Set([...records.values()].flatMap((record) => record.tools))]
    try {
      onStateChange?.(state)
    } catch {
      // Status persistence must never break agent creation.
    }
  }

  const wrapAgent = (agent) => {
    if (!active || agent === null || agent === undefined || records.has(agent)) return
    if (agent.ctx === null || agent.ctx === undefined || agent.ctx.tools === null || agent.ctx.tools === undefined) return
    const tools = agent.ctx.tools
    if (typeof tools.get !== 'function' || typeof tools.register !== 'function') return
    const disposers = []
    const names = []
    for (const toolName of ESCALATION_TOOLS) {
      try {
        const original = tools.get(toolName, agent)
        if (original === undefined) continue
        const wrapper = makeSandboxEscalationWrapper(original, { isGlmRoute })
        if (wrapper === original) continue
        disposers.push(tools.register(wrapper))
        names.push(toolName)
      } catch (error) {
        state.errors.push(`${toolName}: ${errorText(error)}`)
        logWarn?.(`dsh-glm-termux-fix: could not install the sandbox escalation wrapper for ${toolName}: ${errorText(error)}`)
      }
    }
    if (disposers.length === 0) return
    records.set(agent, { disposers, tools: names })
    notify()
  }

  ctx.effect(() => () => {
    active = false
    for (const record of records.values()) {
      for (const dispose of record.disposers) {
        try {
          dispose()
        } catch {
          // The agent's scope may already be disposed.
        }
      }
    }
    records.clear()
    notify()
  }, 'dsh-glm-termux-fix: sandbox escalation wrappers')

  ctx.on('agent/created', ({ agent }) => {
    wrapAgent(agent)
    return undefined
  }, { global: true })

  ctx.on('agent/disposed', ({ agent }) => {
    const record = records.get(agent)
    if (record === undefined) return
    records.delete(agent)
    for (const dispose of record.disposers) {
      try {
        dispose()
      } catch {
        // The agent's scope may already be disposed.
      }
    }
    notify()
  }, { global: true })

  try {
    const agents = ctx.get?.('agents')
    if (agents !== null && agents !== undefined && typeof agents.list === 'function') {
      for (const agent of agents.list()) wrapAgent(agent)
    }
  } catch (error) {
    state.errors.push(`agents.list: ${errorText(error)}`)
    logWarn?.(`dsh-glm-termux-fix: could not enumerate existing agents for sandbox escalation: ${errorText(error)}`)
  }

  return { wrapAgent }
}
