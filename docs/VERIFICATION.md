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

## 1.3.0 (2026-12-20)

- Reloaded the plugin through `plugin_manager` after the version bump;
  `application: "applied"` and the status file reported version `1.3.0` with
  all three GLM-only prompt sections and
  `command: { "name": "glm-fix", "registered": true }`. The status flag is
  written by the plugin only after the real `commands` service invokes its
  registration callback.
- Command/handler tests (isolated harness, not a model call):
  - `/glm-fix` and `/glm-fix status` reported the route, effective feature
    values with config/session source, and the global pi-ai patch state.
  - `/glm-fix off` made all three prompt section texts empty for that
    Session on the next assembly; a second Session kept its section texts.
    `/glm-fix on` and per-feature `on|off` restored the values.
  - Feature aliases (`readPermissionClarification`,
    `readOnlyCommandExecution`, `permissionModeGuidance`, `all`, etc.),
    case-insensitivity, and extra whitespace were accepted.
  - `/glm-fix text-content on|off` returned an error-style explanation of the
    process-wide upstream patch, changed no prompt override, and did not
    modify any file.
  - `/glm-fix reset` restored config defaults; unknown arguments returned an
    error without changing state; non-GLM routes were reported as not
    receiving the prompt sections and section text remained empty.
  - The handler never invoked an agent message method; DSH records only its
    own log-type `command/run` / `command/done` events when a real UI invokes
    the command.
- Live UI invocation of `/glm-fix` was not exercised by this development
  session because the agent tool set has no slash-command UI dispatch. The
  command is registered in the running process (status flag above); manual
  GUI steps are listed in README's verification checklist.
- Follow-up (2026-12-21): `/glm-fix status` and `/glm-fix help` were later
  executed through a live Web command adapter in a GLM session and both
  returned success. Toggle commands (`on/off/reset`) remained covered by the
  isolated harness and were not recorded in that UI session.
- Public installation verification in isolated temporary `DSH_HOME` profiles:
  - `dsh plugin --profile web add github:pythonWsr/dsh-glm-termux-fix`
    installed the then-current public release (`1.2.0`), added the bundle to
    the profile selection, and `--dump-config` showed the plugin row.
  - The public tag tarball URL for `v1.2.0` installed the same way.
  - A `pnpm pack` tarball of the local `v1.3.0` checkout installed into a
    fresh temporary profile (`dsh plugin --profile web add <tgz>`), included
    the new `lib/glm-fix-command.js`, `lib/session-overrides.js`, and
    `dsh-promotion.json`, and its composition showed the plugin row.
  - In an isolated profile first installed from the public Git spec (`1.2.0`),
    adding the packed `1.3.0` tarball replaced the dependency with `1.3.0`
    while keeping the bundle selected (update path exercised).
  - In this environment a global Git URL rewrite redirected GitHub HTTPS to
    SSH; the isolated public-Git test used a temporary empty Git config so
    pnpm could resolve the public repository over HTTPS. README notes this
    transport caveat for users with a similar configuration.
  - npm publication was not available for 1.3.0 because the package was
    private; it is available from 1.3.1 onward (see 1.3.1 notes).
  - The commit, tag and GitHub Release for 1.3.0 were subsequently completed;
    the public repository install path was verified later.
- Repository metadata updated: public description now includes the
  permission/approval guidance and `/glm-fix`; topics include `dsh-plugin`,
  `dsh`, `deepseek-harness`, `glm`, `zhipu`, and `termux`.

## 1.3.1 (2026-12-21)

- `/glm-fix status` and `/glm-fix help` were executed through the live Web
  command adapter and returned success. Toggle commands were covered by the
  isolated harness (see 1.3.0).
- npm: `dsh-glm-termux-fix@1.3.1` was published to the public registry
  (manually with a 2FA-bypass token because the browser could not complete
  interactive 2FA). `npm view` reports `1.3.1` as `latest`. In a fresh
  temporary `DSH_HOME`, `dsh plugin --profile web add dsh-glm-termux-fix`
  installed 1.3.1 and selected its bundle row.
- `package.json` no longer declares `private`; README documents npm, Git,
  tarball, and local installation paths.
- Added `.github/workflows/npm-publish.yml` for npm Trusted Publishing (GitHub
  OIDC; `id-token: write`, no `NPM_TOKEN`). It runs on `v*` tag pushes and
  manual dispatch, verifies the tag matches the package version, and skips
  versions already present on npm.
- The OIDC publish branch was not exercised by the already-published 1.3.1
  release; future tagged releases use it. The npm side must be configured with
  workflow filename `npm-publish.yml`; if it names a GitHub environment, the
  publish job needs the matching `environment`.

## 1.4.0 (2026-12-21)

- Reloaded through `plugin_manager` after the version bump;
  `application: "applied"` and the status file reported version `1.4.0` with
  all three GLM-only prompt sections and `command.registered: true`; the pi-ai
  patch stayed `applied` / `legacy`.
- Direct/PTC presentation tests (isolated harness using `toolStep.declarations`
  and, as a fallback, a stub `tools.getAll(agent)`):
  - Declarations containing `read`/`bash` selected the direct variants; the
    generated direct permission guidance was byte-for-byte unchanged from the
    previous release for all tested mode/approval combinations.
  - A single `run_code` root declaration selected the PTC variants. All three
    sections referenced only a top-level `run_code` call plus
    `tools.read`/`tools.bash`/`tools.request_writable_path`/`tools.safety_ask`/
    `tools.ask_user_question` SDK bindings, included example `run_code` JSON
    arguments, and no longer told the model to call read/bash directly.
  - Unrecognized declarations used conditional wording; the optional tools
    service provided a working fallback; non-GLM routes yielded empty text.
  - The new PTC hint config values customized or suppressed only the PTC
    variants; direct variants were unaffected. `/glm-fix off`/`reset` affected
    only the invoking Session in PTC assemblies; `status` reported the tool
    presentation; applying the plugin without a commands service succeeded and
    left the command unregistered while the prompt sections still worked.
- Live direct GLM session: after the 1.4.0 reload, the model made two direct
  `read` tool calls in one turn and answered correctly (no regression).
- Live PTC/Code Mode GLM session (ptc preset, glm-4-flash): the admitted
  system prompt used only the PTC variants and remained consistent with
  `tools:ptc-only`. The model still did not emit a `run_code` tool call when
  asked to read a new temporary file with random content; it wrote
  `tools.read` and the JSON arguments as plain text instead. The same happened
  when the user explicitly instructed it to call `run_code`. This is
  recorded as a model capability limitation, not as a prompt presentation
  conflict; the session log contained no `tool/call` event. Manual verification
  in a new or re-selected PTC session is listed in README.
- Dependency declarations: `package.json` now declares
  `@deepseek-ai/dsh-system-prompt` as a peer plus optional peers
  `@deepseek-ai/dsh-commands`, `@deepseek-ai/dsh-sandbox-policy`,
  `@deepseek-ai/dsh-user-approval`, `@deepseek-ai/dsh-tools`, and
  `@deepseek-ai/dsh-tool-registry-ptc` (all marked optional via
  `peerDependenciesMeta`). The plugin does not depend on or modify the local
  GLM preset, `dsh-glm-mode`, or `dsh-agent-preset`, and contains no local
  preset path.
- Packaging: a packed `1.4.0` tarball installed into a fresh isolated profile
  with only peer-dependency warnings, selected the bundle, and contained
  `lib/tool-presentation.js` and the existing runtime files.
- Release/publication note: the `v1.4.0` tag is the release source and its
  push triggers the repository's Trusted Publishing workflow; the protected
  `main` branch update is blocked by the development environment's worktree
  guard and must be fast-forwarded by the maintainer. Check the repository's
  Actions/Releases and the npm registry for the actual publication result.

## 1.5.0 (2026-12-23)

- Reinstalled the local bundle through `plugin_manager` (the profile stores a
  package copy, so an in-place file edit does not update it without reinstall).
  The status file reported version `1.5.0`, `command.registered: true`, all
  three prompt sections, and the pi-ai patch as `applied` / `legacy`.
- FR-12 live diagnostics: the status file reported the target pi-ai file
  (`1.10.0`, source `state`), the ESM runtime resolution probe returning the
  same file with `matchesSelected: true`, and no warnings. `scripts/patch-pi-ai.mjs
  diagnose` and `status` include the same read-only diagnostics.
- Synthetic multi-copy / `.asar` test: a temporary profile copy and an
  `app.asar` path were created alongside the real installation copy. With an
  explicit `upstreamPiAiFile` override, diagnostics found three copies,
  selected the explicit `.asar` path, reported `insideAsar: true`, and emitted
  multiple-copy and `.asar` warnings without writing any file.
- pi-ai compatibility: `@earendil-works/pi-ai` 1.9.1, 1.10.0, and 1.11.0
  copies in an isolated temporary directory were inspected as `missing`,
  applied to `applied` / `plugin`, and reverted back to `missing`; the
  existing matcher/backup/rollback behavior is preserved.
- Release/auto-patch decision: `autoPatchUpstream` remains opt-in (`false`) per
  the original FR-3 requirement. README, startup warnings, and `/glm-fix
  status` now clearly state that installing the plugin does not mutate pi-ai
  automatically, that `apply` or `autoPatchUpstream: true` is required, and
  that a file-level `applied` state is not proof that the running process
  loaded that patched copy (runtime probe, multiple copies, `.asar`, and
  restart warnings are shown). Backups, rollback, and explicit
  `upstreamPiAiFile` remain unchanged.
- Direct GLM regression after the 1.5.0 reinstall: a read of a newly created
  temporary file with random content produced a direct `read` tool call and
  the correct answer. PTC prompt compatibility is unchanged from 1.4.0; the
  previously documented `glm-4-flash` PTC tool-call limitation remains.
- FR-13 needs no plugin code change: documentation now uses the correct ids
  `glm-4.7-flash` and `glm-4.6v-flash`, marks `glm-4.6-vflash` as invalid,
  and records that low/medium/high are equivalent thinking-on settings,
  `off` disables thinking, and `reasoning_effort` is GLM-5.2+ only. The plugin
  does not modify reasoning blocks or provider parameters; the user-corrected
  profile model/off settings were left untouched.
- FR-14 evaluation only: `dsh-glm-direct-mode@1.0.0` contains the preset patch
  but neither the pi-ai user-content patch nor a dependency declaration. The
  report recommends a dependency/companion-install solution and warns against
  duplicating patch logic. No files in that repository were modified.
- Dependencies: `@earendil-works/pi-ai` was added as an optional peer
  (`^1.9.1`) for the in-process resolution probe; no runtime import was added.
- Packaging: a locally packed `1.5.0` tarball installed into a fresh isolated
  profile with only peer-dependency warnings, and selected the bundle.
- Windows/DSH `0.3.0-rc.3`/Desktop `.asar` behavior was not tested in this
  environment; the diagnostics intentionally report that as unverified.

## 1.6.0 (2026-12-25)

- FR-15 defaults: the schema reports `autoPatchUpstream: true`, and the bundle
  `cordis.patch.yml` sets `autoPatchUpstream: true`. A clean temporary
  environment (pi-ai 1.11.0 copy, no explicit config key) was activated with
  no command-line `apply`: the plugin detected `missing`, created one backup,
  applied the patch (`state: applied`, `origin: plugin`), wrote the backup
  path into plugin state, reported the runtime resolution as matching, and
  emitted both a log message and `/glm-fix status`/status-file restart hint
  ("restart DSH before relying on it in the running process").
- Explicit opt-out: with `autoPatchUpstream: false`, the same unpatched copy
  stayed byte-identical, the patch state remained `missing`, and diagnostics/
  warnings told the user to apply it or enable automatic application.
- Legacy patch: a manually patched pi-ai copy stayed byte-identical
  (`state: applied`, `origin: legacy`); automatic application did not stack a
  second patch or create a new backup.
- Explicit global commands: `/glm-fix text-content apply` changed the clean
  copy to `applied` with a backup and explicitly stated global scope and the
  DSH restart requirement; `/glm-fix text-content revert` restored the
  original bytes and `missing`; `on`/`off` aliases behaved the same way.
  The commands did not create session prompt overrides.
- Prompt-only commands: `/glm-fix on`, `off`, and `reset` changed only the
  in-memory prompt overrides; the upstream file remained byte-identical. When
  a legacy patch was present, `/glm-fix off` did not revert it.
- Failure safety: unsupported layouts, a read-only target, and an explicit
  target under an `app.asar` path each remained byte-identical; activation and
  `/glm-fix text-content apply` returned specific warnings/errors (`.asar`,
  non-writable, unrecognized layout). No partial write was observed.
- The direct/PTC prompt paths, `/glm-fix` session-scope handling, and the
  existing `autoPatchUpstream: false` diagnostic behavior were not changed;
  the prior 1.5.0 tests remain relevant. `safety_check` passed after the code
  and profile-compatible configuration changes.
- Live local-link profile reload: the plugin reported version `1.6.0`,
  `autoPatchUpstream: true`, patch state `applied` / `origin: legacy`, no
  restart requirement (the existing legacy patch was not rewritten), and the
  `/glm-fix` command registered.
- CLI check on a temporary pi-ai 1.11.0 copy: `apply` and `revert` succeeded;
  applying to a path under `.asar` exited non-zero with a `.asar` error and
  left the file unchanged.
- Not-found path: an isolated activation with no pi-ai package and no explicit
  override reported `not-found`, listed the attempted locations, and
  `/glm-fix text-content apply` returned a "cannot locate" error without
  modifying anything.
- The direct GLM route was re-checked after the 1.6.0 reload: a request to read
  a newly created random-token file produced a direct `read` tool call and the
  correct answer; the existing PTC model limitation is unchanged.
- Windows/DSH `0.3.0-rc.3` default auto-apply, global commands and restart
  hints were not tested in a Windows environment.

## 1.7.0 (2026-12-26)

Final DSH 0.3.x compatibility release. DSH 0.4.0 is not adapted or tested;
`engines.dsh` remains `^0.3.0-rc.1`.

- FR-16 retry-policy diagnostics: the live local-link reload of `1.7.0`
  reported `glm` and `zai` routes with the DSH default
  `normal/maxRetries=5/initialDelayMs=500/maxDelayMs=10000/jitterRatio=0.1`
  and the default retryable code set containing `RATE_LIMIT`; warnings were
  emitted. The recommended `initialDelayMs: 5000`, `maxDelayMs: 120000`,
  `jitterRatio: 0.2` object was accepted by DSH's `resolveRetryPolicy`.
  A fake extended policy was reported as `meetsRecommendation=yes` with no
  warning. The current profile was not modified; the user must apply the
  snippet. A real post-configuration 429 wait was not exercised in this
  session.
- FR-17 sandbox escalation: existing logs confirm the failure shape
  `SandboxUnavailableError` / `SANDBOX_UNAVAILABLE` in a workspace-write +
  approval-ask session. Agent-scoped wrappers registered for live agents
  (`bash`, multiple live agents) with no errors, and a normal bash call in a live
  direct GLM session still succeeded. Unit tests cover: one-time retry with
  danger-full-access + justification; no retry for approval never, override
  never, danger-full-access, unknown mode, non-GLM provider, existing
  escalation arguments, or a schema without `sandbox_permissions`; wrapper
  schema/description/output/guidance preservation; and cleanup.
- FR-17 boundary: the second invocation re-enters the bash/pwsh tool's own
  escalation approval, not the outer `tools/pre-execute` listeners for the
  same command. The actual approval card/approve/reject UI flow was not
  completed by this automation session; it needs a manual GUI check with an
  approval answerer. No approval policy, permission preset, sandbox backend,
  or other plugin was modified. The original bash/pwsh schema is not
  dynamically trimmed for approval `never`; the wrapper only declines to
  auto-retry in that case, leaving DSH's existing rejection behavior.
- Windows was not tested. DSH 0.4.0 tool APIs are not covered.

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
