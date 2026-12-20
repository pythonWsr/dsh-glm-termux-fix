/**
 * Per-session prompt feature overrides for the `/glm-fix` command (FR-8).
 *
 * Overrides live only in process memory, keyed by the live Session object.
 * They are deliberately not written to the Session log, profile files, or
 * plugin state: restarting/reloading the plugin drops them and the configured
 * defaults apply again. FR-1 (`text-content`) is not stored here because its
 * patch is a process-wide upstream file change and cannot be safely toggled
 * per session; `/glm-fix` reports that global state instead.
 */

const overrides = new WeakMap()

export const PROMPT_FEATURES = Object.freeze([
  Object.freeze({
    id: 'read-permission',
    configKey: 'readPermissionClarification',
    label: 'Reading-permission clarification',
    aliases: Object.freeze(['read-permission', 'readPermissionClarification']),
  }),
  Object.freeze({
    id: 'readonly-command',
    configKey: 'readOnlyCommandExecution',
    label: 'Read-only diagnostic command guidance',
    aliases: Object.freeze(['readonly-command', 'readOnlyCommandExecution', 'read-only-command']),
  }),
  Object.freeze({
    id: 'permission-mode',
    configKey: 'permissionModeGuidance',
    label: 'Permission-mode and approval guidance',
    aliases: Object.freeze(['permission-mode', 'permissionModeGuidance']),
  }),
])

export const TEXT_CONTENT_FEATURE = 'text-content'
export const ALL_FEATURE = 'all'

const PROMPT_FEATURE_BY_ID = new Map(PROMPT_FEATURES.map((feature) => [feature.id, feature]))
const TOKEN_TO_FEATURE = new Map()
for (const feature of PROMPT_FEATURES) {
  for (const alias of feature.aliases) TOKEN_TO_FEATURE.set(alias.toLowerCase(), feature.id)
}
TOKEN_TO_FEATURE.set('text-content', TEXT_CONTENT_FEATURE)
TOKEN_TO_FEATURE.set('textcontentcompat', TEXT_CONTENT_FEATURE)
TOKEN_TO_FEATURE.set('all', ALL_FEATURE)

function isSessionObject(session) {
  return session !== null && (typeof session === 'object' || typeof session === 'function')
}

export function isPromptFeature(featureId) {
  return PROMPT_FEATURE_BY_ID.has(featureId)
}

export function promptFeatureConfigKey(featureId) {
  return PROMPT_FEATURE_BY_ID.get(featureId)?.configKey
}

/**
 * Resolve a user token (case-insensitive) to a supported feature id:
 * `read-permission`, `readonly-command`, `permission-mode`, `text-content`,
 * or `all`. Returns undefined for anything else.
 */
export function resolveFeatureToken(token) {
  if (typeof token !== 'string') return undefined
  return TOKEN_TO_FEATURE.get(token.trim().toLowerCase())
}

export function getPromptOverride(session, featureId) {
  if (!isSessionObject(session) || !PROMPT_FEATURE_BY_ID.has(featureId)) return undefined
  return overrides.get(session)?.get(featureId)
}

export function setPromptOverride(session, featureId, value) {
  if (!isSessionObject(session) || !PROMPT_FEATURE_BY_ID.has(featureId)) return false
  let map = overrides.get(session)
  if (map === undefined) {
    map = new Map()
    overrides.set(session, map)
  }
  map.set(featureId, value === true)
  return true
}

export function clearPromptOverrides(session) {
  if (!isSessionObject(session)) return false
  return overrides.delete(session)
}

export function hasPromptOverrides(session) {
  if (!isSessionObject(session)) return false
  const map = overrides.get(session)
  return map !== undefined && map.size > 0
}

export function effectivePromptFeature(session, featureId, configDefault) {
  const override = getPromptOverride(session, featureId)
  if (override !== undefined) return override
  return configDefault === true
}

export function promptFeatureSource(session, featureId) {
  return getPromptOverride(session, featureId) === undefined ? 'config' : 'session'
}
