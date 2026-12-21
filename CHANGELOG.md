# Changelog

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
