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

## 1.2.0 (2026-12-20)

- Reloaded the plugin through `plugin_manager` after the version bump;
  `application: "applied"` and the status file reported version `1.2.0` with
  the three GLM-only prompt sections registered. The live configuration
  schema exposed `permissionModeGuidance` and `permissionModeHint`.
- Isolated harness checks:
  - GLM routes received the generated permission guidance; `deepseek-official`
    received an empty string.
  - `workspace-write` + `ask` guidance mentioned the real mode and policy, the
    no-sandbox-backend situation, `sandbox_permissions: "danger-full-access"`
    with a justification, waiting for `allowed-once`, `request_writable_path`,
    `safety_ask`, and never approving its own requests.
  - `read-only` + `ask` guidance stated that writes are not permitted, asked
    the user to switch the permission preset, and kept the command escalation
    path.
  - `danger-full-access` + `never` guidance allowed direct reads/read-only
    commands and warned that `request_writable_path` is rejected while approval
    prompts are disabled.
  - Restricted modes with `approval/policy: never` explicitly forbade setting
    `sandbox_permissions`, retrying, or bypassing the sandbox.
  - `readOnlyCommandExecution: false`, `permissionModeGuidance: false`, and
    empty hint values suppressed their respective sections; the FR-2 section
    remained available.
- Live `workspace-write` + `ask` GLM session: the system prompt recorded the
  `dsh-glm-termux-fix:permission-mode` section with the detected
  `workspace-write` / `ask` state; a read request called `read` successfully.
  A requested read-only GitHub Actions diagnostic command produced a `bash`
  tool call with `sandbox_permissions: "danger-full-access"` and a
  justification; DSH logged an approval request and waited for the user's
  decision. The user then approved that request once (`allowed-once`); the
  approved `bash` call executed and returned the failed-run list, which the
  assistant reported. The model did not approve its own request. The model
  first asked the user for the justification wording; the prompt text was
  tightened to tell it to write the justification itself, and the updated
  guidance was admitted before the escalation call.
- Live `danger-full-access` + `never` GLM session: the system prompt recorded
  `danger-full-access` / `never`; read tool calls worked without an approval
  prompt.
- Non-GLM session: no plugin section appeared in its system prompt events, and
  `read` tool calls still worked.
- Not live-verified: `read-only` mode behavior and the rejection/session-cancel
  branch in the `workspace-write` session. Manual UI/CLI verification steps
  are in README. The `request_writable_path` and `safety_ask` tools are
  platform-provided; the plugin only describes them in its prompt and did not
  replace or simulate their approval channels.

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
