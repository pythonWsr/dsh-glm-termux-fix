#!/usr/bin/env node
/**
 * Manual, idempotent control of the pi-ai text-content patch.
 *
 *   node scripts/patch-pi-ai.mjs status  [--file <path>]
 *   node scripts/patch-pi-ai.mjs diagnose [--file <path>]
 *   node scripts/patch-pi-ai.mjs apply   [--file <path>]
 *   node scripts/patch-pi-ai.mjs revert  [--file <path>]
 *
 * No API keys or credentials are read or printed. The default target is
 * auto-detected from $DSH_INSTALL_DIR, the plugin's saved state, or the
 * installed DSH next to the running node entry point.
 */
import {
  applyPiAiPatch,
  diagnosePiAiPatch,
  inspectPiAiPatch,
  resolvePiAiFile,
  revertPiAiPatch,
} from '../lib/pi-ai-patch.js'
import { readState, resolveStateDir, writeState } from '../lib/state.js'

const COMMANDS = new Set(['status', 'diagnose', 'apply', 'revert', 'restore'])
const argv = process.argv.slice(2)
const command = argv.find((value) => COMMANDS.has(value)) ?? 'status'
const fileIndex = argv.indexOf('--file')
const fileArgument = fileIndex >= 0 && typeof argv[fileIndex + 1] === 'string'
  ? argv[fileIndex + 1]
  : ''
const stateDir = resolveStateDir()
const previous = readState(stateDir) ?? {}
const resolved = resolvePiAiFile({ file: fileArgument, stateDir })
const diagnostics = diagnosePiAiPatch({
  file: fileArgument,
  stateDir,
  checkRuntime: false,
})

if (resolved.file === null) {
  const failure = {
    ok: false,
    command,
    error: 'could not locate @earendil-works/pi-ai',
    tried: resolved.tried,
  }
  if (command === 'status' || command === 'diagnose') failure.diagnostics = diagnostics
  console.log(JSON.stringify(failure, null, 2))
  process.exit(1)
}

const before = inspectPiAiPatch(resolved.file)
const result = {
  ok: true,
  command,
  file: resolved.file,
  piAiVersion: resolved.version,
  stateBefore: before.state,
  originBefore: before.origin,
}

if (command === 'apply') {
  if (before.state === 'unsupported') {
    result.ok = false
    result.error = 'unrecognized pi-ai layout; file left unchanged'
  } else {
    const outcome = applyPiAiPatch(resolved.file, { stateDir, version: resolved.version })
    result.changed = outcome.changed
    result.stateAfter = outcome.state
    result.originAfter = outcome.origin
    if (outcome.backupPath) result.backupPath = outcome.backupPath
    if (outcome.error) {
      result.error = outcome.error
      result.ok = false
    }
    if (outcome.state === 'unsupported') result.ok = false
  }
} else if (command === 'revert' || command === 'restore') {
  if (before.state !== 'applied') {
    result.changed = false
    result.stateAfter = before.state
    result.originAfter = before.origin
    result.note = 'patch is not present; nothing to revert'
  } else {
    const outcome = revertPiAiPatch(resolved.file, {
      stateDir,
      backupPath: previous.backupPath,
    })
    result.changed = outcome.changed
    result.stateAfter = outcome.state
    result.originAfter = outcome.origin
    if (outcome.backupPath) result.backupPath = outcome.backupPath
    if (outcome.error) {
      result.error = outcome.error
      result.ok = false
    }
    if (outcome.state === 'unsupported') result.ok = false
  }
}

const after = inspectPiAiPatch(resolved.file)
if (command === 'status') {
  result.state = after.state
  result.origin = after.origin
  result.sha256 = after.sha256
  result.backupPath = previous.backupPath ?? null
  result.diagnostics = diagnostics
} else if (command === 'diagnose') {
  result.state = after.state
  result.origin = after.origin
  result.sha256 = after.sha256
  result.backupPath = previous.backupPath ?? null
  result.diagnostics = diagnostics
} else {
  result.state = after.state
  result.origin = after.origin
  result.sha256 = after.sha256
  try {
    writeState(stateDir, {
      ...previous,
      updatedAt: new Date().toISOString(),
      lastFile: resolved.file,
      piAiVersion: resolved.version ?? previous.piAiVersion ?? null,
      patchState: after.state,
      patchOrigin: after.origin,
      appliedByPlugin: after.state === 'applied' && after.origin === 'plugin',
      backupPath: result.backupPath ?? previous.backupPath ?? null,
    })
  } catch (error) {
    result.stateWriteError = error instanceof Error ? error.message : String(error)
  }
}

if (!result.ok) process.exitCode = 1
console.log(JSON.stringify(result, null, 2))
