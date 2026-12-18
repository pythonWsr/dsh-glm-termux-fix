/**
 * Plugin-owned state and status files live under
 * `$DSH_HOME/dsh-glm-termux-fix/` (default `~/.dsh/dsh-glm-termux-fix/`).
 * Nothing here is part of the session log, and nothing here stores keys or
 * file contents.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export function resolveStateDir() {
  const override = process.env.DSH_GLM_TERMUX_FIX_STATE_DIR
  if (typeof override === 'string' && override.trim().length > 0) {
    return resolve(override.trim())
  }
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim().length > 0
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(home, 'dsh-glm-termux-fix')
}

export function backupDir(stateDir) {
  return join(stateDir, 'backups')
}

export function readState(stateDir) {
  try {
    const parsed = JSON.parse(readFileSync(join(stateDir, 'state.json'), 'utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(temp, path)
}

export function writeState(stateDir, state) {
  writeJsonAtomic(join(stateDir, 'state.json'), state)
}

export function writeStatus(stateDir, status) {
  writeJsonAtomic(join(stateDir, 'status.json'), status)
}
