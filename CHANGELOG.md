# Changelog

## 1.7.0 - 2026-12-26

Final declared DSH 0.3.x compatibility release. DSH 0.4.0 adaptation is not
started; `engines.dsh` remains `^0.3.0-rc.1` and this version does not claim
0.4.0 compatibility.

### Added

- FR-16: read-only retry-policy diagnostics via
  `ctx.get('llm').providerRetryPolicy(provider)`. Activation logs and
  `/glm-fix status`/status.json show each configured GLM-style route's
  `mode`, `maxRetries`, `retryableCodes`, `initialDelayMs`, `maxDelayMs` and
  `jitterRatio`, and warn while it still uses the short DSH default backoff.
  README includes an executable profile `retryPolicy` snippet
  (`initialDelayMs: 5000`, `maxDelayMs: 120000`, `jitterRatio: 0.2`, keep
  default retryable codes); the plugin never edits the user's profile. The
  current profile was not modified and still reports the DSH defaults.
- FR-17: agent-scoped `bash`/`pwsh` tool-definition wrappers that preserve the
  original schema/description/output/presentation/guidance. Only after an
  original call throws `SANDBOX_UNAVAILABLE`, and only for a GLM/Zhipu route
  in a restricted mode with effective approval `ask` and no existing
  escalation arguments, the wrapper retries once with
  `sandbox_permissions: danger-full-access` plus a justification. The retry
  enters the tool's existing one-time approval flow; it never auto-approves.
  `approval=never`/override-never, danger-full-access, non-GLM routes,
  unknown services/state, or tool schemas without escalation arguments keep
  the original behavior/error. `sandboxEscalation: false` disables the
  wrappers. `/glm-fix status` reports wrapped agents/tools and errors.
- Optional peers `@deepseek-ai/dsh-llm` and `@deepseek-ai/dsh-agent` for the
  optional retry-policy/agent services (both `peerDependenciesMeta.optional`).

### Changed

- `/glm-fix` status/help now include FR-16 retry-policy diagnostics and FR-17
  sandbox-wrapper diagnostics. Existing prompt-session behavior, `/glm-fix
  on|off|reset`, and explicit global text-content commands are unchanged.
- README/CHANGELOG/docs updated for the final 0.3.x scope, Windows/0.4
  limitations, and the FR-17 implementation/verification boundaries.
- Version bumped to `1.7.0`.

### Verification notes

- Live DSH 0.3.0-rc.1: wrappers registered for live agents (`bash`), normal
  bash and read calls still worked; `llm.providerRetryPolicy('glm')` reported
  the default `normal/maxRetries=5/500/10000/0.1` with `RATE_LIMIT` in the
  retryable set, and the diagnostics warned as designed.
- Unit tests cover escalation retry, approval never/override-never,
  danger-full-access, unknown mode, non-GLM provider, existing escalation
  args, missing schema, wrapper clone preserving schema/guidance, and
  installer cleanup.
- Retry-policy diagnostics were unit-tested for default vs recommended
  policies and validated the recommended object with DSH's
  `resolveRetryPolicy` helper.
- Not verified end-to-end: a real approval prompt/approve/reject (automation
  cannot act as the user's approval answerer), a real 429 after profile
  config, Windows, and DSH 0.4.0.

## 1.6.0 - 2026-12-25

### Added

- FR-15: `/glm-fix text-content apply` and `/glm-fix text-content revert`
  (`on`/`off` are aliases) explicitly apply or revert the global upstream
  pi-ai patch. They reuse the existing detection, backup, rollback and
  failure-protected write path, report that the operation is global and
  affects every session using that pi-ai, and remind the user to restart DSH
  (never restarting it automatically). The command never edits profile
  configuration, permission policy or other plugins.
- Restart visibility: when the plugin writes/reverts the patch during the
  current process (automatic activation or an explicit `/glm-fix` command),
  status/commands/logs keep the "restart DSH" reminder even when filesystem
  timestamp granularity makes the file mtime ambiguous. A separate CLI
  process relies on its own activation/status diagnostics.
- The patch operation result now records its backup path in the plugin state
  during automatic activation as well, preserving rollback after an
  automatic apply.

### Changed

- FR-15 default: `autoPatchUpstream` now defaults to `true` in the schema and
  bundle `cordis.patch.yml`, so a new install applies the pi-ai patch during
  activation when `textContentCompat: true` (after taking a pristine backup).
  Explicit `autoPatchUpstream: false` remains an opt-out and only diagnoses/
  reports the missing patch. An already patched file (including a manual/
  legacy patch) is not rewritten.
- Write safety: targets inside `.asar`, non-writable targets, and
  unrecognized layouts are blocked with diagnostics and the file remains
  unchanged; the CLI now reports failure when an apply/revert returns an
  error.
- `/glm-fix on|off`, `/glm-fix reset` and `/glm-fix status` remain
  prompt-override/read-only operations and do not implicitly apply or revert
  the global pi-ai patch. `/glm-fix help` and `status` explain the global
  scope and restart requirement.
- README, command help and verification notes updated; command-line
  `scripts/patch-pi-ai.mjs apply` is no longer required for normal use.
- Windows/DSH 0.3.0-rc.3 behavior remains unverified in this release.

## 1.5.0 - 2026-12-23

### Added

- FR-12: read-only pi-ai patch diagnostics. `diagnosePiAiPatch()` reports the
  selected target file, version, patch state/origin/source, writability and
  `.asar` packaging; discovers multiple copies across DSH installation/profile
  `node_modules`, `node_modules/.pnpm`, `NODE_PATH`, and Electron
  `process.resourcesPath` asar/app candidates; and compares them with the
  running process's ESM resolution probe (`import.meta.resolve`, root fallback).
  Warnings cover missing/unsupported patches, multiple copies, runtime
  mismatch, unwritable files, `.asar` paths, and a target modified after the
  process started (restart needed).
- `/glm-fix status` now shows target file details, runtime resolution,
  additional copies and diagnostics warnings, including `autoPatchUpstream`.
- `scripts/patch-pi-ai.mjs diagnose` prints the full diagnostics; `status`
  includes them; `apply`/`revert` behavior, backups and explicit
  `upstreamPiAiFile` are unchanged.
- Optional `@earendil-works/pi-ai` peer declaration (`^1.9.1`) for the
  in-process resolution probe (no import of pi-ai, no new runtime dependency).

### Changed

- Evaluated `autoPatchUpstream` default `false` against FR-1 and kept it
  opt-in: automatic upstream mutation remains explicit, while install,
  startup logs and `/glm-fix status` now clearly state that the patch must be
  applied and that a file-level `applied` state does not prove the running
  process loaded that copy. Existing detection, backup, rollback and failure
  messages are preserved.
- FR-13 documentation: correct model ids `glm-4.7-flash` and
  `glm-4.6v-flash` (`glm-4.6-vflash` is marked as an invalid id); low/medium/
  high are documented as equivalent thinking-on settings, `off` disables
  thinking, and `reasoning_effort` is documented as GLM-5.2+ only. No code
  changes were needed for reasoning blocks; the plugin does not modify them.
- FR-14 evaluation only: documented the `dsh-glm-direct-mode@1.0.0` gap
  (no pi-ai user-content patch, no dependency declaration) and proposed
  dependency/companion-install options. The direct-mode repository was not
  modified; user confirmation is pending.
- Version bumped to `1.5.0`; README, locale metadata and verification notes
  updated for FR-12–FR-14.

### Verification notes

- Patch detection/apply/revert tested on `@earendil-works/pi-ai` 1.9.1, 1.10.0
  and 1.11.0 copies in an isolated temporary directory.
- Multi-copy and `.asar` diagnostics tested with synthetic copies and an
  `upstreamPiAiFile` override; Windows Desktop remains unverified.
- Direct/PTC prompt detection and `/glm-fix` override harness tests remain
  unchanged; live `glm-4-flash` direct/PTC behavior and the existing limits
  are documented in `docs/VERIFICATION.md`.

## 1.4.0 - 2026-12-21

### Added

- FR-11: direct and PTC/Code Mode prompt compatibility. The plugin now
  detects the current tool presentation from the public
  `AssembleContext.toolStep.declarations` (`@deepseek-ai/dsh-tools`) and, as a
  fallback, the optional `tools.getAll(agent)` root entries.
  - Direct presentations keep the existing `read`/`bash` instructions
    unchanged.
  - PTC/Code Mode (`run_code` declared without direct read/bash) receives new
    PTC variants that call `tools.read(...)`, `tools.bash(...)`,
    `tools.request_writable_path(...)`, `tools.safety_ask(...)`, and
    `tools.ask_user_question(...)` inside a top-level `run_code` tool call,
    with example `run_code` JSON arguments. No prompt tells the model to call
    a tool that is not top-level in the current presentation.
  - When the presentation cannot be determined, the sections use conditional
    wording that matches whichever tool names the actual tool list declares.
- Config entries `readPermissionHintPtc`, `readOnlyCommandHintPtc`, and
  `permissionModeHintPtc` for the PTC variants. The existing direct hint keys
  keep their previous meaning.
- `/glm-fix status` now also reports the current tool presentation. Help text
  explains direct vs PTC adaptation. Session overrides remain isolated per
  Session and work in both presentations.

### Changed

- Permission/approval guidance generated by `buildPermissionGuidance` now
  accepts the detected presentation. Direct output is byte-for-byte unchanged;
  PTC output routes every command/write/approval instruction through a
  `run_code` program's SDK bindings. The plugin never modifies a preset, tool
  presentation, permission policy, approval decision, or guard.
- Version bumped to `1.4.0`; README documents FR-11, the new PTC config keys,
  manual direct/PTC verification steps, and explicit peer declarations.

### Dependencies

- Declared peer dependencies for the DSH services used:
  `@deepseek-ai/dsh-system-prompt` (required) and optional peers
  `@deepseek-ai/dsh-commands`, `@deepseek-ai/dsh-sandbox-policy`,
  `@deepseek-ai/dsh-user-approval`, `@deepseek-ai/dsh-tools`, and
  `@deepseek-ai/dsh-tool-registry-ptc` in `peerDependencies` with
  `peerDependenciesMeta` optional marks. No dependency on or modification of
  the local GLM preset, `dsh-glm-mode`, or `dsh-agent-preset`.

### Verification notes

- Direct GLM session regression: after 1.4.0 reload, two direct `read` tool
  calls in one turn and the final answer succeeded.
- PTC session: the admitted system prompt used only the PTC variants and
  matched `tools:ptc-only`; `glm-4-flash` still emitted `tools.read` as plain
  text without a `run_code` tool call, even when explicitly instructed to call
  `run_code`. This is reported as a model capability limitation, not a prompt
  conflict. See `docs/VERIFICATION.md`.
- Isolated tests cover direct/PTC/unknown detection, `/glm-fix` off/on/reset
  in PTC and direct assemblies, non-GLM exclusion, and missing `commands`
  service degradation.

## 1.3.1 - 2026-12-21

### Added

- Published the package to npm as `dsh-glm-termux-fix` (public registry,
  version 1.3.1). README now documents the npm install/update path
  (`dsh-glm-termux-fix`) while keeping Git, tarball and local installs as
  fallbacks.
- Added `.github/workflows/npm-publish.yml` for npm Trusted Publishing
  (GitHub OIDC; no `NPM_TOKEN`). It publishes on `v*` tag pushes or manual
  dispatch and skips versions already present on npm.

### Changed

- Removed `private: true` from `package.json`; no runtime code changes.
- Verified `/glm-fix status` and `/glm-fix help` through a live Web UI command
  invocation in a GLM session.

## 1.3.0 - 2026-12-20

### Added

- FR-8: an optional `/glm-fix` command registered through
  `@deepseek-ai/dsh-commands` when that service is composed. It supports
  `status` (and no arguments), `on`, `off`, per-feature `on|off`, `all`,
  `reset`, and `help`, with case-insensitive and extra-whitespace tolerant
  parsing. Session prompt overrides live in process memory per Session and
  reset on restart or plugin reload.
- Feature names: `read-permission` / `readPermissionClarification`,
  `readonly-command` / `readOnlyCommandExecution`,
  `permission-mode` / `permissionModeGuidance`, and
  `text-content` / `textContentCompat` (status only). Unknown arguments
  return an error and change nothing.
- `status` reports the current route, the effective on/off state and source
  (config default or session override) for each prompt feature, and the
  global pi-ai `text-content` patch state. Non-GLM/Zhipu routes are clearly
  marked as not receiving the prompt sections.
- FR-9: repository topics (`dsh-plugin` and related), public install/update
  documentation for the DSH 0.3.0-rc.1 plugin manager's Git and tarball
  paths, a GitHub Release, and an optional R4 draft
  (`dsh-promotion.json`, not asserting any index acceptance).

### Changed

- The FR-2/FR-4/FR-6 section providers now consult the session override before
  the config default; `/glm-fix off` therefore removes all three GLM-only
  sections for that session on the next assembly without touching other
  sessions or the config.
- `/glm-fix text-content on|off` intentionally does not modify the upstream
  pi-ai file; it returns the process-wide patch state and explains the config
  + reload/restart or `scripts/patch-pi-ai.mjs` paths.
- Version bumped to `1.3.0`; README, configuration notes, and sanitized
  verification notes updated for the command and public installation.

### Security

- The command creates no model-visible message and only mutates in-memory
  prompt overrides for the invoking Session. It never edits profile files,
  upstream files, permission presets, approval policies, or guard decisions.
- Public repository audit excludes credentials, local state/logs, real
  session IDs, and local absolute paths.

## 1.2.0 - 2026-12-20

### Added

- FR-6: a GLM/Zhipu-only system prompt section
  `dsh-glm-termux-fix:permission-mode` whose core text is generated from the
  session's effective sandbox mode and approval policy. It adapts guidance for
  `read-only`, `workspace-write`, and `danger-full-access`, with `ask` and
  `never`, instead of assuming full permissions.
- FR-7: approval-channel guidance for the DSH platform tools: `bash`
  `sandbox_permissions` + `justification` one-shot escalation,
  `request_writable_path`, `safety_ask`, and `ask_user_question`. The plugin
  never changes permission presets, approval policies, sandbox behavior, or
  guard decisions.
- Config entries `permissionModeGuidance` (default `true`) and
  `permissionModeHint` (default empty; optional extra text appended to the
  generated guidance).

### Changed

- `read-permission` and `read-only-commands` default text no longer claim that
  read-only checks never need approval; approval requirements are now stated
  from the actual session permission state.
- Brokered restricted-mode `bash` calls are described with the real
  Termux/Android behavior: no usable sandbox backend, so an approval escalation
  to `danger-full-access` may be required and denied/cancelled/unavailable
  requests must stop.
- Version bumped to `1.2.0`; `cordis.patch.yml` enables
  `permissionModeGuidance` by default; README and sanitized verification notes
  updated with manual permission-switch verification steps.

### Security

- The new section only reads `sandboxPolicy.resolve()` and
  `approval.overrideOf()`/`approval.config.policy`. It writes no session
  events, changes no permission state, and contains no credentials or file
  contents.

## 1.1.0 - 2026-12-19

### Added

- FR-4: a GLM-only system prompt section
  `dsh-glm-termux-fix:read-only-commands` telling the model to run explicitly
  requested read-only diagnostic commands (for example `git status` or
  `gh run list`) with `bash` instead of handing them to the user, while leaving
  real write/delete approval rules unchanged.
- Config entries `readOnlyCommandExecution` (default `true`) and
  `readOnlyCommandHint` (default built-in text).
- FR-5: public repository metadata, `LICENSE`, this changelog, `.gitignore`,
  and a sanitized public verification document.

### Changed

- Version bumped to `1.1.0`; `package.json` now declares `repository`,
  `homepage`, `bugs`, and keywords.
- `cordis.patch.yml` enables `readOnlyCommandExecution` by default.
- README rewritten for installation/update/rollback from the public repository.

### Security

- Diagnostics and state files never include API keys, credentials, or file
  contents.
- `.gitignore` excludes credentials, local DSH state, backups, logs, and
  temporary files from the public repository.

## 1.0.0 - 2026-12-18

### Added

- FR-1: detectable, backed-up, reversible pi-ai `openai-completions` patch that
  sends text-only user content as a plain string. The existing manual patch is
  recognized as a compatible legacy patch and is not applied twice.
- FR-2: GLM/Zhipu-only `systemPrompt` section clarifying that reading files
  (including paths outside the workspace) does not need write/delete
  permission, with configuration to disable or customize it.
- FR-3: bundle metadata, configuration schema/defaults, diagnostics, readable
  state/output, and manual `status` / `apply` / `revert` patch commands.
