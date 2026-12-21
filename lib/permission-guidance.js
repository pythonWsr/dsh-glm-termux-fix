/**
 * Mode- and approval-aware guidance for GLM/Zhipu routes (FR-6, FR-7).
 *
 * DSH already reports the sandbox mode and approval policy through its own
 * runtime context. This module lets the GLM-only prompt sections say the same
 * thing accurately and, more importantly, tell GLM which DSH approval channel
 * applies to the current session. It only reads state; it never changes a
 * session's permission preset, approval policy, sandbox, or guard.
 */

const KNOWN_MODES = new Set(['read-only', 'workspace-write', 'danger-full-access'])
const KNOWN_APPROVALS = new Set(['ask', 'never'])

function normalizeMode(mode) {
  return KNOWN_MODES.has(mode) ? mode : 'unknown'
}

function normalizeApproval(approval) {
  return KNOWN_APPROVALS.has(approval) ? approval : 'unknown'
}

/**
 * Read the effective permission state for one Session through DSH's public
 * services. A missing service or an invalid policy degrades to "unknown"
 * rather than throwing inside a prompt provider.
 *
 * @param ctx - the plugin context (Cordis) with optional `sandboxPolicy` and `approval` services.
 * @param session - the Session receiving the prompt; may be undefined in diagnostics.
 * @returns `{ mode, approval }`; each is null when it cannot be read.
 */
export function readSessionPermissionState(ctx, session) {
  let mode = null
  let approval = null
  if (session === undefined || session === null) return { mode, approval }
  try {
    const sandboxPolicy = typeof ctx.get === 'function' ? ctx.get('sandboxPolicy') : undefined
    if (sandboxPolicy !== undefined && typeof sandboxPolicy.resolve === 'function') {
      const policy = sandboxPolicy.resolve({ session })
      if (policy !== undefined && typeof policy.mode === 'string') mode = policy.mode
    }
  } catch {
    // An unreadable policy keeps the unknown-mode fallback.
  }
  try {
    const approvalService = typeof ctx.get === 'function' ? ctx.get('approval') : undefined
    if (approvalService !== undefined) {
      let override
      if (typeof approvalService.overrideOf === 'function') override = approvalService.overrideOf(session)
      const configured = approvalService.config !== undefined && typeof approvalService.config.policy === 'string'
        ? approvalService.config.policy
        : undefined
      approval = override ?? configured ?? null
    }
  } catch {
    // An unreadable approval policy keeps the conservative fallback.
  }
  return { mode, approval }
}

const READ_OK = '- Reads, including files outside the workspace, work without approval.'

const SAFETY_ASK = '- If `dsh-safety` blocks a write or delete, call `safety_ask` with the target `path`, `kind`, and the what/why/consequence/alternative explanation, tell the user the request id, and wait for `dsh-safety allow <id>`. The model can never approve its own request; do not bypass or rename around the guard.'

const GENERAL_CONSENT = '- For general consent or a permission-preset change, use `ask_user_question` or a normal reply, state the exact request, and wait for the user\'s answer. Never approve your own requests.'

function requestWritablePathGuidance(approval) {
  if (approval === 'never') {
    return '- Approval prompts are disabled, so `request_writable_path` will be rejected; do not call it. If a protected or outside-workspace path must be written, explain the limitation and ask the user to change the permission preset or approval policy outside this turn.'
  }
  if (approval === 'ask') {
    return '- For repeated writes to a protected area or a path outside the workspace, call `request_writable_path` with `path` and `justification` when the tool or guard indicates it; wait for the user\'s decision and stop if the grant is denied or later withdrawn.'
  }
  return '- If approval prompts are available, `request_writable_path` (`path` + `justification`) can request write access for a protected or outside-workspace path; wait for the decision and stop if rejected or unavailable. Do not assume approval is available.'
}

function bashEscalationGuidance(approval) {
  if (approval === 'never') {
    return '- Approval prompts are disabled and this Termux/Android host has no usable sandbox backend, so commands that need a sandbox cannot run in this restricted mode. Do not set `sandbox_permissions`, do not retry, and do not try to bypass the sandbox. Explain the limitation and ask the user to switch the session to `danger-full-access` or change the approval policy outside this turn.'
  }
  if (approval === 'ask') {
    return '- This Termux/Android host has no usable sandbox backend, so a plain `bash` call in this restricted mode may fail with `SANDBOX_UNAVAILABLE`. To run a command the user asked for, call `bash` with `sandbox_permissions: "danger-full-access"` and a one-sentence `justification` that you write yourself from the user\'s request and the command\'s purpose — do not ask the user to supply the justification text. If the plain call already failed with `SANDBOX_UNAVAILABLE`, retry the exact same command once with those fields. This raises a one-time user approval request; wait for the result. Only `allowed-once` runs that one call; if it is rejected, cancelled, or unavailable, stop and report — never retry or loop.'
  }
  return '- This host has no usable sandbox backend, so a plain `bash` call in this restricted mode may fail with `SANDBOX_UNAVAILABLE`. If approval prompts are available, request a one-time escalation with `sandbox_permissions: "danger-full-access"` and a one-sentence `justification`, then wait for the decision; if it is rejected, cancelled, or unavailable, stop and explain. Do not assume approval is available and never retry.'
}

const UNKNOWN_MODE_BASH = '- If a `bash` call fails with `SANDBOX_UNAVAILABLE` or another permission error, follow the tool\'s own escalation instructions. Only request a sandbox escalation when approval prompts are available; never set `sandbox_permissions` under `approval/policy: never`, and stop if a request is rejected, cancelled, or unavailable.'

const KNOWN_PRESENTATIONS = new Set(['direct', 'ptc'])

function normalizePresentation(presentation) {
  return KNOWN_PRESENTATIONS.has(presentation) ? presentation : 'unknown'
}

function ptcRequestWritablePathGuidance(approval) {
  if (approval === 'never') {
    return '- Approval prompts are disabled, so `tools.request_writable_path(...)` will be rejected; do not call it. If a protected or outside-workspace path must be written, explain the limitation and ask the user to change the permission preset or approval policy outside this turn.'
  }
  if (approval === 'ask') {
    return '- For repeated writes to a protected area or a path outside the workspace, call `tools.request_writable_path({ path, justification })` inside `run_code` when the tool or guard indicates it; wait for the user\'s decision and stop if the grant is denied or later withdrawn.'
  }
  return '- If approval prompts are available, `tools.request_writable_path({ path, justification })` inside `run_code` can request write access for a protected or outside-workspace path; wait for the decision and stop if rejected or unavailable. Do not assume approval is available.'
}

function ptcBashEscalationGuidance(approval) {
  if (approval === 'never') {
    return '- Approval prompts are disabled and this Termux/Android host has no usable sandbox backend, so commands that need a sandbox cannot run in this restricted mode. Do not set `sandbox_permissions` on `tools.bash`, do not retry, and do not try to bypass the sandbox. Explain the limitation and ask the user to switch the session to `danger-full-access` or change the approval policy outside this turn.'
  }
  if (approval === 'ask') {
    return '- This Termux/Android host has no usable sandbox backend, so a plain `tools.bash(...)` call inside `run_code` in this restricted mode may fail with `SANDBOX_UNAVAILABLE`. To run a command the user asked for, call `tools.bash({ description, command, workdir, sandbox_permissions: "danger-full-access", justification: "..." })` inside `run_code` (or retry the same program call once with those fields after that error). Write the justification yourself from the user\'s request and the command\'s purpose — do not ask the user to supply the justification text. This raises a one-time user approval request; wait for the result. Only `allowed-once` runs that one call; if it is rejected, cancelled, or unavailable, stop and report — never retry or loop.'
  }
  return '- This host has no usable sandbox backend, so a plain `tools.bash(...)` call inside `run_code` in this restricted mode may fail with `SANDBOX_UNAVAILABLE`. If approval prompts are available, request a one-time escalation with `sandbox_permissions: "danger-full-access"` and a one-sentence `justification`, then wait for the decision; if it is rejected, cancelled, or unavailable, stop and explain. Do not assume approval is available and never retry.'
}

const PTC_SAFETY_ASK = '- If `dsh-safety` blocks a write or delete, call `tools.safety_ask({...})` inside `run_code` with the target `path`, `kind`, and the what/why/consequence/alternative explanation, tell the user the request id, and wait for `dsh-safety allow <id>`. The model can never approve its own request; do not bypass or rename around the guard.'

const PTC_GENERAL_CONSENT = '- For general consent or a permission-preset change, call `tools.ask_user_question(...)` inside `run_code` when that binding is declared, or use a normal reply; state the exact request and wait for the user\'s answer. Never approve your own requests.'

const PTC_UNKNOWN_MODE_BASH = '- If a `tools.bash(...)` call fails with `SANDBOX_UNAVAILABLE` or another permission error, follow the tool\'s own escalation instructions inside `run_code`. Only request a sandbox escalation when approval prompts are available; never set `sandbox_permissions` under `approval/policy: never`, and stop if a request is rejected, cancelled, or unavailable.'

function buildPtcPermissionGuidance(mode, approval) {
  const lines = [
    '## Session permission and approval channels (PTC / Code Mode)',
    '',
    'DSH reports this session\'s effective permission state as: sandbox mode `' + mode + '`, approval policy `' + approval + '`. This is the real configuration; do not assume wider access or an available approval prompt.',
    'This session uses PTC/Code Mode tool presentation: only the program entry `run_code` is directly callable. Other tools are SDK bindings inside `run_code`; call them as `await tools.<name>(args)` (for example `tools.read`, `tools.bash`, `tools.request_writable_path`, `tools.safety_ask`, `tools.ask_user_question`) and use `inspect(...)` to show results. Use an actual `run_code` tool call for these bindings; do not write a tool name such as `tools.read(...)` as plain text. Never emit a top-level call for a name that is not in the session\'s tool list.',
    '',
  ]
  if (mode === 'danger-full-access') {
    lines.push('- Reads, including files outside the workspace, and read-only diagnostic commands work without extra approval inside `run_code` via `tools.read(...)` / `tools.bash(...)`; do not ask for extra approval first.')
    lines.push('- Writes, edits, deletes, and repairs still follow this session\'s real write-protection and safety rules.')
    lines.push(ptcRequestWritablePathGuidance(approval))
    lines.push(PTC_SAFETY_ASK)
    lines.push(PTC_GENERAL_CONSENT)
  } else if (mode === 'workspace-write') {
    lines.push('- Reads, including files outside the workspace, work without approval inside `run_code` via `tools.read(...)`.')
    lines.push('- Writes inside the workspace follow this session\'s write-protection rules.')
    lines.push(ptcRequestWritablePathGuidance(approval))
    lines.push(ptcBashEscalationGuidance(approval))
    lines.push(PTC_SAFETY_ASK)
    lines.push(PTC_GENERAL_CONSENT)
  } else if (mode === 'read-only') {
    lines.push('- Reads, including files outside the workspace, work without approval inside `run_code` via `tools.read(...)`.')
    lines.push('- Writing, editing, deleting, or repairing files is not permitted in read-only mode. Do not attempt a bypass or claim a change was made. If a modification is needed, explain the limitation and ask the user to switch the session to `workspace-write` or `danger-full-access` (use `tools.ask_user_question(...)` inside `run_code` when declared, or a normal reply), then wait for the switch before writing. `tools.request_writable_path` cannot lift read-only mode.')
    lines.push(ptcBashEscalationGuidance(approval))
    lines.push(PTC_SAFETY_ASK)
    lines.push(PTC_GENERAL_CONSENT)
  } else {
    lines.push('- The effective sandbox mode could not be detected. Do not assume full access or that approval is available. Reads normally work via `tools.read(...)` inside `run_code`; for commands or writes, follow the tool\'s own errors and approval prompts inside `run_code`, wait for the user, and never retry a rejected action or bypass a guard.')
    lines.push(ptcRequestWritablePathGuidance(approval))
    lines.push(PTC_UNKNOWN_MODE_BASH)
    lines.push(PTC_SAFETY_ASK)
    lines.push(PTC_GENERAL_CONSENT)
  }
  return lines.join('\n')
}

function buildUnknownPresentationGuidance(mode, approval) {
  const lines = [
    '## Session permission and approval channels',
    '',
    'DSH reports this session\'s effective permission state as: sandbox mode `' + mode + '`, approval policy `' + approval + '`. This is the real configuration; do not assume wider access or an available approval prompt.',
    'The tool presentation could not be detected for this assembly. Use the session\'s actual declared tool list: never emit a top-level call for a name that is not declared. If `read`/`bash` and the approval tools are directly callable, call them directly; if only a program entry (for example `run_code`) is directly callable, call the corresponding SDK bindings (`tools.read`, `tools.bash`, `tools.request_writable_path`, `tools.safety_ask`, `tools.ask_user_question`) inside that program and use `inspect(...)` to show results.',
    '',
  ]
  if (mode === 'danger-full-access') {
    lines.push('- Reads, including files outside the workspace, and read-only diagnostic checks can run without extra approval; do not ask for extra approval first.')
    lines.push('- Writes, edits, deletes, and repairs still follow the session\'s real write-protection and safety rules.')
  } else if (mode === 'workspace-write') {
    lines.push('- Reads, including files outside the workspace, work without approval.')
    lines.push('- Writes inside the workspace follow write-protection; protected or outside-workspace paths may need a DSH write-path approval through `request_writable_path`/its SDK binding when declared.')
    lines.push(approval === 'never'
      ? '- Approval prompts are disabled, so do not request write-path or command escalations; blocked writes remain blocked.'
      : '- Restricted commands on this Termux/Android host may fail with `SANDBOX_UNAVAILABLE`; a one-time escalation with `sandbox_permissions: "danger-full-access"` + `justification` is only allowed when approval prompts are available.')
  } else if (mode === 'read-only') {
    lines.push('- Reads, including files outside the workspace, work without approval.')
    lines.push('- Writing, editing, deleting, or repairing files is not permitted in read-only mode; do not bypass or claim success. Ask the user to switch the session to `workspace-write` or `danger-full-access` and wait; `request_writable_path` (or its SDK binding) cannot lift read-only mode.')
    lines.push(approval === 'never'
      ? '- Approval prompts are disabled, so do not request command escalations; blocked commands remain blocked.'
      : '- Restricted commands may fail with `SANDBOX_UNAVAILABLE`; a one-time escalation is only allowed with an approval prompt when the policy is `ask`.')
  } else {
    lines.push('- The effective sandbox mode could not be detected. Do not assume full access or that approval is available; follow the tool\'s own errors, wait for the user, and never retry a rejected action or bypass a guard.')
  }
  if (approval === 'never') {
    lines.push('- Approval prompts are disabled (`approval/policy: never`); requests that need approval are rejected automatically. Do not request escalations, do not retry rejected operations, and explain the limitation to the user.')
  } else if (approval === 'ask') {
    lines.push('- Approval is `ask`: use the real DSH approval channel when an operation requires it, wait for the user\'s decision, and stop if it is rejected, cancelled, or unavailable.')
  } else {
    lines.push('- The approval policy could not be detected; do not assume a prompt is available and stop if an approval request is rejected or unavailable.')
  }
  lines.push('- If `dsh-safety` blocks a write or delete, use the `safety_ask` tool or its SDK binding declared in the tool list, give the user the request id, and wait for `dsh-safety allow <id>`. Never self-approve or bypass a guard.')
  lines.push('- For general consent or a permission-preset change, use `ask_user_question` (direct or SDK binding) or a normal reply, and wait for the user\'s answer.')
  return lines.join('\n')
}

/**
 * Build the model-facing guidance for one session state. Only the detected
 * mode's branch is rendered, so the prompt does not claim full access while
 * the session is restricted.
 *
 * @param modeValue - effective sandbox mode or anything else (rendered as unknown).
 * @param approvalValue - effective approval policy or anything else (rendered as unknown).
 * @param presentationValue - `'direct'`, `'ptc'`, or anything else (rendered as a conditional fallback).
 * @returns the prompt section text.
 */
export function buildPermissionGuidance(modeValue, approvalValue, presentationValue = 'direct') {
  const mode = normalizeMode(modeValue)
  const approval = normalizeApproval(approvalValue)
  const presentation = normalizePresentation(presentationValue)
  if (presentation === 'ptc') return buildPtcPermissionGuidance(mode, approval)
  if (presentation === 'unknown') return buildUnknownPresentationGuidance(mode, approval)
  const lines = [
    '## Session permission and approval channels',
    '',
    'DSH reports this session\'s effective permission state as: sandbox mode `' + mode + '`, approval policy `' + approval + '`. This is the real configuration; do not assume wider access or an available approval prompt.',
    '',
  ]

  if (mode === 'danger-full-access') {
    lines.push('- Reads, including files outside the workspace, work without approval. Read-only diagnostic commands can be run directly with `bash`; do not ask for extra approval first.')
    lines.push('- Writes, edits, deletes, and repairs still follow this session\'s real write-protection and safety rules.')
    lines.push(requestWritablePathGuidance(approval))
    lines.push(SAFETY_ASK)
    lines.push(GENERAL_CONSENT)
  } else if (mode === 'workspace-write') {
    lines.push(READ_OK)
    lines.push('- Writes inside the workspace follow this session\'s write-protection rules.')
    lines.push(requestWritablePathGuidance(approval))
    lines.push(bashEscalationGuidance(approval))
    lines.push(SAFETY_ASK)
    lines.push(GENERAL_CONSENT)
  } else if (mode === 'read-only') {
    lines.push(READ_OK)
    lines.push('- Writing, editing, deleting, or repairing files is not permitted in read-only mode. Do not attempt a bypass or claim a change was made. If a modification is needed, explain the limitation and ask the user to switch the session to `workspace-write` or `danger-full-access` (use `ask_user_question` or a normal reply), then wait for the switch before writing. `request_writable_path` cannot lift read-only mode.')
    lines.push(bashEscalationGuidance(approval))
    lines.push(SAFETY_ASK)
    lines.push(GENERAL_CONSENT)
  } else {
    lines.push('- The effective sandbox mode could not be detected. Do not assume full access or that approval is available. Reads normally work; for commands or writes, follow the tool\'s own errors and approval prompts, wait for the user, and never retry a rejected action or bypass a guard.')
    lines.push(requestWritablePathGuidance(approval))
    lines.push(UNKNOWN_MODE_BASH)
    lines.push(SAFETY_ASK)
    lines.push(GENERAL_CONSENT)
  }

  return lines.join('\n')
}
