/**
 * Detect, apply, back up and revert the one upstream source change this plugin
 * needs: `@earendil-works/pi-ai`'s openai-completions converter sends text-only
 * user content as a plain string instead of an array of text parts.
 *
 * The change is intentionally narrow and self-checking:
 *   - it only rewrites the user branch guarded by `if (content.length === 0)`;
 *   - it only matches the exact pi-ai 1.10.0 layout, otherwise it reports
 *     `unsupported` and leaves the file untouched;
 *   - before the first write it stores the pristine file in the plugin state
 *     directory, and every write is atomic.
 *
 * The manually applied legacy patch (`// dsh-termux-fix:`) is recognized as an
 * already-satisfied compatible form, so the plugin never stacks a second edit
 * on top of it.
 */
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { backupDir, readState, resolveStateDir } from './state.js'

export const PATCH_MARKER = '// dsh-glm-termux-fix:'
export const LEGACY_MARKER = '// dsh-termux-fix:'
export const PATCH_VERSION = 1
export const PI_AI_RELATIVE_FILE = 'dist/api/openai-completions.js'

/**
 * Matches the pristine pi-ai 1.10.0 user branch. Groups:
 *   1 = prefix through `role: "user",\n`
 *   2 = `continue` indentation
 *   3 = `params.push` indentation
 *   4 = `role` indentation
 *   5 = `content` indentation
 */
const ORIGINAL_PATTERN = /(if \(content\.length === 0\)\n(\s+)continue;\n(\s+)params\.push\(\{\n(\s+)role: "user",\n)(\s+)content,(?=\n\s+\}\);)/;

/** Matches either this plugin's patch or the recognized manual legacy patch. */
const PATCHED_PATTERN = /(if \(content\.length === 0\)\n(\s+)continue;\n(\s+)params\.push\(\{\n(\s+)role: "user",\n)(?:\s*\/\/ dsh-(?:glm-termux-fix|termux-fix):[^\n]*\n(?:\s*\/\/[^\n]*\n)*?)(\s+)content: content\.every\(\(item\) => item\.type === "text"\)\n\s+\? content\.map\(\(item\) => item\.text\)\.join\("\\n"\)\n\s+: content,(?=\n\s+\}\);)/;

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function patchedReplacement(prefix, indent) {
  return `${prefix}${indent}${PATCH_MARKER} Zhipu's OpenAI-compatible endpoint ignores text\n`
    + `${indent}// parts in a user content array; send text-only content as a\n`
    + `${indent}// plain string (the standard Chat Completions form) and keep\n`
    + `${indent}// arrays only when images require them.\n`
    + `${indent}content: content.every((item) => item.type === "text")\n`
    + `${indent}    ? content.map((item) => item.text).join("\\n")\n`
    + `${indent}    : content,`
}

function applyToText(text) {
  return text.replace(ORIGINAL_PATTERN, (full, prefix, _continueIndent, _pushIndent, _roleIndent, indent) => (
    patchedReplacement(prefix, indent)
  ))
}

export function inspectPiAiPatch(file) {
  const text = readFileSync(file, 'utf8')
  const patched = PATCHED_PATTERN.exec(text)
  if (patched !== null) {
    const origin = patched[0].includes(PATCH_MARKER)
      ? 'plugin'
      : patched[0].includes(LEGACY_MARKER) ? 'legacy' : 'unknown'
    return { file, state: 'applied', origin, sha256: sha256(text) }
  }
  if (ORIGINAL_PATTERN.test(text)) {
    return { file, state: 'missing', origin: null, sha256: sha256(text) }
  }
  return { file, state: 'unsupported', origin: null, sha256: sha256(text) }
}

function writeBackup(stateDir, originalText, version) {
  const dir = backupDir(stateDir)
  mkdirSync(dir, { recursive: true })
  const base = `openai-completions-${version ?? 'unknown'}`
  let path = join(dir, `${base}.orig.js`)
  if (existsSync(path)) {
    const existing = readFileSync(path, 'utf8')
    if (existing !== originalText) path = join(dir, `${base}-${Date.now()}.orig.js`)
  }
  if (!existsSync(path)) writeFileSync(path, originalText, { encoding: 'utf8', mode: 0o600 })
  return path
}

function writeAtomic(file, content) {
  const mode = statSync(file).mode & 0o777
  const temp = `${file}.dsh-glm-termux-fix.${process.pid}.tmp`
  writeFileSync(temp, content, 'utf8')
  try {
    chmodSync(temp, mode)
    renameSync(temp, file)
  } catch {
    // Fall back to an in-place write when the directory forbids rename (for
    // example a writable file under a read-only parent directory).
    try {
      writeFileSync(file, content, 'utf8')
      try {
        chmodSync(file, mode)
      } catch {
        // Mode restoration is best effort here.
      }
      try {
        rmSync(temp, { force: true })
      } catch {
        // A leftover temporary file is harmless.
      }
    } catch (fallbackError) {
      try {
        rmSync(temp, { force: true })
      } catch {
        // Keep the original write failure.
      }
      throw fallbackError
    }
  }
}

export function applyPiAiPatch(file, options = {}) {
  const stateDir = options.stateDir ?? resolveStateDir()
  const text = readFileSync(file, 'utf8')
  if (PATCHED_PATTERN.test(text)) {
    return { changed: false, ...inspectPiAiPatch(file) }
  }
  if (!ORIGINAL_PATTERN.test(text)) {
    return { changed: false, file, state: 'unsupported', origin: null, sha256: sha256(text) }
  }
  const patched = applyToText(text)
  if (!PATCHED_PATTERN.test(patched) || ORIGINAL_PATTERN.test(patched)) {
    return {
      changed: false,
      file,
      state: 'unsupported',
      origin: null,
      sha256: sha256(text),
      error: 'replacement self-check failed; upstream file was not modified',
    }
  }
  const backupPath = writeBackup(stateDir, text, options.version ?? null)
  writeAtomic(file, patched)
  return {
    changed: true,
    file,
    state: 'applied',
    origin: 'plugin',
    sha256: sha256(patched),
    backupPath,
  }
}

/**
 * Restore the pristine user branch. When a verified pristine backup is
 * available and reapplying the patch to it reproduces the current file byte for
 * byte, that backup wins; otherwise the recognizable patch is reversed in place.
 */
export function revertPiAiPatch(file, options = {}) {
  const stateDir = options.stateDir ?? resolveStateDir()
  const text = readFileSync(file, 'utf8')
  if (!PATCHED_PATTERN.test(text)) {
    return { changed: false, ...inspectPiAiPatch(file) }
  }
  const candidates = []
  if (typeof options.backupPath === 'string' && options.backupPath.length > 0) candidates.push(options.backupPath)
  const state = readState(stateDir)
  if (state !== null && typeof state.backupPath === 'string') candidates.push(state.backupPath)
  for (const candidate of candidates) {
    try {
      if (!existsSync(candidate)) continue
      const original = readFileSync(candidate, 'utf8')
      if (!ORIGINAL_PATTERN.test(original) || PATCHED_PATTERN.test(original)) continue
      if (applyToText(original) !== text) continue
      writeAtomic(file, original)
      return {
        changed: true,
        file,
        state: 'missing',
        origin: null,
        sha256: sha256(original),
        backupPath: candidate,
      }
    } catch {
      // Try the next backup, then the deterministic reverse path.
    }
  }
  const reverted = text.replace(PATCHED_PATTERN, (full, prefix, _continueIndent, _pushIndent, _roleIndent, indent) => (
    `${prefix}${indent}content,`
  ))
  if (!ORIGINAL_PATTERN.test(reverted) || PATCHED_PATTERN.test(reverted)) {
    return {
      changed: false,
      file,
      state: 'unsupported',
      origin: null,
      sha256: sha256(text),
      error: 'cannot revert: patch layout is not recognized; upstream file was not modified',
    }
  }
  const backupPath = writeBackup(stateDir, reverted, null)
  writeAtomic(file, reverted)
  return {
    changed: true,
    file,
    state: 'missing',
    origin: null,
    sha256: sha256(reverted),
    backupPath,
  }
}

function describePiAiFile(file, source) {
  const absolute = resolve(file)
  const packageDir = resolve(dirname(absolute), '../..')
  let version = null
  try {
    const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
    if (typeof pkg.version === 'string') version = pkg.version
  } catch {
    // Version is diagnostic only.
  }
  return { file: absolute, packageDir, version, source }
}

function findPiAiFile(start) {
  let dir
  try {
    dir = statSync(start).isDirectory() ? resolve(start) : dirname(resolve(start))
  } catch {
    dir = dirname(resolve(start))
  }
  for (;;) {
    const candidate = basename(dir) === 'node_modules'
      ? join(dir, '@earendil-works', 'pi-ai', PI_AI_RELATIVE_FILE)
      : join(dir, 'node_modules', '@earendil-works', 'pi-ai', PI_AI_RELATIVE_FILE)
    if (existsSync(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/**
 * Locate the installed pi-ai converter. Order: explicit config path, the last
 * path recorded by the plugin, `$DSH_INSTALL_DIR`, then the running entry
 * script. Returns an object with `file: null` and the attempted sources when
 * nothing matched.
 */
export function resolvePiAiFile(options = {}) {
  const stateDir = options.stateDir ?? resolveStateDir()
  const tried = []
  const explicit = typeof options.file === 'string' ? options.file.trim() : ''
  if (explicit.length > 0) {
    const resolved = resolve(explicit)
    let direct = resolved
    try {
      if (statSync(resolved).isDirectory()) direct = join(resolved, PI_AI_RELATIVE_FILE)
    } catch {
      // Keep the literal path for the attempt record.
    }
    if (existsSync(direct)) return describePiAiFile(direct, 'config')
    tried.push({ source: 'config', path: direct })
  }
  const state = readState(stateDir)
  if (state !== null && typeof state.lastFile === 'string' && state.lastFile.length > 0) {
    if (existsSync(state.lastFile)) return describePiAiFile(state.lastFile, 'state')
    tried.push({ source: 'state', path: state.lastFile })
  }
  const starts = []
  if (typeof process.env.DSH_INSTALL_DIR === 'string' && process.env.DSH_INSTALL_DIR.trim().length > 0) {
    starts.push({ source: 'DSH_INSTALL_DIR', path: process.env.DSH_INSTALL_DIR.trim() })
  }
  if (typeof process.argv[1] === 'string' && process.argv[1].trim().length > 0) {
    starts.push({ source: 'argv', path: dirname(resolve(process.argv[1].trim())) })
  }
  for (const start of starts) {
    const found = findPiAiFile(start.path)
    if (found !== null) return describePiAiFile(found, start.source)
    tried.push({ source: start.source, path: start.path })
  }
  return { file: null, packageDir: null, version: null, source: null, tried }
}
