/**
 * FR-16: inspect the resolved retry policy of GLM provider routes and report
 * whether it still uses DSH's short default backoff.
 *
 * `retryPolicy` is owned by the provider route (`llm-pi-ai.providers.<name>`)
 * and is captured when that route is registered. A plugin cannot replace the
 * route's retry policy safely, and must not edit the user's profile. This
 * module therefore only reads the public `llm` service and returns diagnostics
 * plus the recommended profile values. The user applies the configuration and
 * restarts DSH.
 */

export const GLM_RETRY_RECOMMENDATION = Object.freeze({
  mode: 'normal',
  maxRetries: 5,
  backoff: Object.freeze({
    initialDelayMs: 5000,
    maxDelayMs: 120000,
    jitterRatio: 0.2,
  }),
  retryableCodes: 'keep DSH defaults (includes RATE_LIMIT)',
})

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

function meetsRecommendation(policy) {
  return policy.mode === 'normal'
    && Number.isSafeInteger(policy.maxRetries)
    && policy.maxRetries >= GLM_RETRY_RECOMMENDATION.maxRetries
    && policy.initialDelayMs >= GLM_RETRY_RECOMMENDATION.backoff.initialDelayMs
    && policy.maxDelayMs >= GLM_RETRY_RECOMMENDATION.backoff.maxDelayMs
    && policy.jitterRatio >= GLM_RETRY_RECOMMENDATION.backoff.jitterRatio
    && Array.isArray(policy.retryableCodes)
    && policy.retryableCodes.includes('RATE_LIMIT')
}

function policySummary(policy, provider) {
  const summary = {
    provider,
    mode: policy.mode,
    initialDelayMs: policy.initialDelayMs,
    maxDelayMs: policy.maxDelayMs,
    jitterRatio: policy.jitterRatio,
    meetsRecommendation: meetsRecommendation(policy),
  }
  if (policy.mode === 'normal') {
    summary.maxRetries = policy.maxRetries
    summary.retryableCodes = Array.isArray(policy.retryableCodes) ? [...policy.retryableCodes] : []
  }
  return summary
}

/**
 * Read each configured GLM-style provider route's resolved retry policy via
 * the optional `llm` service. Missing services/unknown routes degrade to a
 * diagnostic, never an exception.
 */
export function readGlmRetryPolicies(ctx, providerNames) {
  const result = {
    available: false,
    providerPolicyService: 'ctx.get("llm").providerRetryPolicy',
    recommendation: GLM_RETRY_RECOMMENDATION,
    routes: [],
    errors: [],
    warnings: [],
  }
  const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : undefined
  if (llm === undefined || llm === null || typeof llm.providerRetryPolicy !== 'function') {
    result.warnings.push('Cannot read the GLM retry policy: the llm (or providerRetryPolicy) service is unavailable; the effective 429 backoff is unknown.')
    return result
  }
  result.available = true
  const names = Array.isArray(providerNames)
    ? [...new Set(providerNames.filter((name) => typeof name === 'string' && name.length > 0))]
    : ['glm']
  let registered = null
  try {
    if (typeof llm.listProviders === 'function') {
      const providers = llm.listProviders()
      if (Array.isArray(providers)) {
        registered = new Set(providers
          .map((entry) => entry?.id)
          .filter((id) => typeof id === 'string' && id.length > 0))
      }
    }
  } catch {
    registered = null
  }
  for (const provider of names) {
    if (registered !== null && registered.size > 0 && !registered.has(provider)) continue
    try {
      const policy = llm.providerRetryPolicy(provider)
      if (policy === null || policy === undefined || typeof policy !== 'object') {
        result.errors.push(`${provider}: providerRetryPolicy returned no policy`)
        continue
      }
      const summary = policySummary(policy, provider)
      result.routes.push(summary)
      if (!summary.meetsRecommendation) {
        const backoff = summary.mode === 'normal'
          ? `maxRetries=${summary.maxRetries}, retryableCodes=${summary.retryableCodes.join(',') || '(none)'}, `
          : 'mode=always (not recommended; unbounded retry), '
        result.warnings.push(
          `GLM provider "${provider}" currently uses ${summary.mode} with ${backoff}`
          + `initialDelayMs=${summary.initialDelayMs}, maxDelayMs=${summary.maxDelayMs}, jitterRatio=${summary.jitterRatio}. `
          + `Recommended (apply explicitly in ` + '`llm-pi-ai.providers.' + provider + '.retryPolicy`' + ` and restart DSH): `
          + 'mode: normal, maxRetries: 5, backoff: { initialDelayMs: 5000, maxDelayMs: 120000, jitterRatio: 0.2 }; keep DSH default retryableCodes (includes RATE_LIMIT).',
        )
      }
    } catch (error) {
      result.errors.push(`${provider}: ${errorText(error)}`)
    }
  }
  if (result.routes.length === 0) {
    result.warnings.push(
      'Cannot read any configured GLM provider retry policy'
      + (result.errors.length > 0 ? ` (${result.errors.join('; ')})` : '')
      + '; verify the provider names and that the llm routes are registered.',
    )
  }
  return result
}

/** Format one resolved policy for the /glm-fix status text. */
export function formatRetryPolicy(policy) {
  if (policy === null || policy === undefined || typeof policy !== 'object') return 'unknown'
  const parts = [`provider=${policy.provider ?? '?'}`, `mode=${policy.mode ?? '?'}`]
  if (policy.mode === 'normal') {
    parts.push(`maxRetries=${policy.maxRetries ?? '?'}`)
    parts.push(`retryableCodes=${Array.isArray(policy.retryableCodes) ? policy.retryableCodes.join(',') : '?'}`)
  }
  parts.push(`initialDelayMs=${policy.initialDelayMs ?? '?'}`)
  parts.push(`maxDelayMs=${policy.maxDelayMs ?? '?'}`)
  parts.push(`jitterRatio=${policy.jitterRatio ?? '?'}`)
  parts.push(policy.meetsRecommendation === true ? 'meetsRecommendation=yes' : 'meetsRecommendation=no')
  return parts.join(' ')
}
