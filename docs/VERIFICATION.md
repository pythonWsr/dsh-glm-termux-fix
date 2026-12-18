# Verification notes (sanitized)

This is the public, sanitized verification summary. Local paths, real session
IDs, internal state, and raw transcripts are kept outside the public repository.
No API keys, credentials, or file contents are reproduced here.

## Environment

| Item | Value |
|---|---|
| Platform | Termux / Android |
| DSH | `0.3.0-rc.1` |
| Profile | `web` |
| `@earendil-works/pi-ai` | `1.10.0` |
| Node | `v26.15.0` |

## 1.0.0 baseline (2026-12-18)

- Installed as a local bundle through `plugin_manager`; installation returned
  `application: "applied"` and the plugin row was active.
- `dsh --profile web --dump-config` showed the composed plugin row and config.
- pi-ai patch status: `applied`, origin `legacy` (an existing manual patch was
  recognized and not applied twice).
- Patch self-test on a temporary copy: revert -> missing -> revert (no change)
  -> apply -> applied/plugin -> apply (no change) -> backup restore matched
  byte-for-byte. The real upstream file was unchanged by the self-test.
- GLM conversation: a request to read a file outside the workspace produced a
  `tool/call` with `name=read` and returned the content. A resumed session
  performed the same read.
- Multi-turn test: a later turn invoked `read` and then `glob` successfully; the
  user message reached the model in both turns.
- Non-GLM session: tool calls still worked and no plugin prompt section was
  admitted into its system prompt.
- Config toggle checks in an isolated harness: disabling the reading-permission
  clarification or setting its hint to an empty string suppressed that section
  for GLM routes; disabling the compatibility layer with automatic upstream
  patching enabled restored the original pi-ai file on a temporary copy.
- UI rendering of the plugin row, icon, and detail page was not verified in a
  browser; exported locale JSON, SVG icon, and manifest fields were checked.

## 1.1.0 (2026-12-19)

- Reloaded the plugin through `plugin_manager` after the version bump;
  `application: "applied"` and the status file reported version `1.1.0` with
  both prompt sections registered.
- The live configuration schema listed `readOnlyCommandExecution` and
  `readOnlyCommandHint` in addition to the previous options.
- FR-4 live test in a GLM session: the user asked for a read-only GitHub
  Actions diagnostic command via `bash`. The session log admitted the new
  section `dsh-glm-termux-fix:read-only-commands`, then recorded a `tool/call`
  with `name=bash`, command `gh run list --status failure --limit 10`, and the
  requested working directory. The tool returned the run list and the assistant
  reported it. No write, edit, or delete tool call occurred in that turn.
- Non-GLM regression: the `deepseek-official` session made successful tool
  calls after the reload, and its system prompt events did not contain either
  plugin section.
- FR-1/FR-2 regression: a resumed GLM session received the new section and,
  when asked to read a file outside the workspace, called `read` and returned
  the correct first line.
- Isolated harness checks: `readOnlyCommandExecution: false` and an empty
  `readOnlyCommandHint` suppressed the FR-4 section for GLM routes; non-GLM
  providers received an empty string; the FR-2 reading-permission section
  remained available when FR-4 was disabled.
- Real permission and approval rules were not changed. Only prompt text and
  configuration were added; destructive write tests were intentionally not
  performed.

## Patch and rollback checks

```text
node scripts/patch-pi-ai.mjs status
# -> applied (origin: legacy when the manual patch is present)

node scripts/patch-pi-ai.mjs apply   # idempotent
node scripts/patch-pi-ai.mjs revert  # idempotent; backs up before writing
```

Backups live under `$DSH_HOME/dsh-glm-termux-fix/backups/`. Uninstalling the
plugin does not automatically revert the upstream pi-ai file; run the `revert`
command first when that is desired.
