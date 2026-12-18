# Changelog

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
