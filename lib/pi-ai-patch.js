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
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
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
  if (isInsideAsar(file)) {
    return {
      changed: false,
      file,
      state: 'blocked',
      origin: null,
      sha256: sha256(text),
      error: 'target is inside a .asar archive; refusing to modify it in place',
    }
  }
  if (!canWrite(file)) {
    return {
      changed: false,
      file,
      state: 'blocked',
      origin: null,
      sha256: sha256(text),
      error: 'target file is not writable by this process; refusing to modify it',
    }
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
  try {
    writeAtomic(file, patched)
  } catch (error) {
    return {
      changed: false,
      file,
      state: 'error',
      origin: null,
      sha256: sha256(text),
      backupPath,
      error: `failed to write the patched file: ${errorText(error)}`,
    }
  }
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
  if (isInsideAsar(file)) {
    return {
      changed: false,
      file,
      state: 'blocked',
      origin: null,
      sha256: sha256(text),
      error: 'target is inside a .asar archive; refusing to modify it in place',
    }
  }
  if (!canWrite(file)) {
    return {
      changed: false,
      file,
      state: 'blocked',
      origin: null,
      sha256: sha256(text),
      error: 'target file is not writable by this process; refusing to modify it',
    }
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
      try {
        writeAtomic(file, original)
      } catch (error) {
        return {
          changed: false,
          file,
          state: 'error',
          origin: null,
          sha256: sha256(text),
          backupPath: candidate,
          error: `failed to restore the original pi-ai file: ${errorText(error)}`,
        }
      }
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
  try {
    writeAtomic(file, reverted)
  } catch (error) {
    return {
      changed: false,
      file,
      state: 'error',
      origin: null,
      sha256: sha256(text),
      backupPath,
      error: `failed to restore the original pi-ai file: ${errorText(error)}`,
    }
  }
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
  const runtime = resolveRuntimePiAiFile()
  if (runtime.file !== null && existsSync(runtime.file)) {
    return describePiAiFile(runtime.file, 'runtime-resolution')
  }
  if (runtime.error !== null) tried.push({ source: 'runtime-resolution', path: runtime.error })
  return { file: null, packageDir: null, version: null, source: null, tried }
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

function realKey(file) {
  try {
    return realpathSync(file)
  } catch {
    return resolve(file)
  }
}

export function samePiAiFile(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  return realKey(left) === realKey(right)
}

function isInsideAsar(file) {
  return /\.asar(?:[\\/]|$)/i.test(file)
}

function canWrite(path) {
  try {
    accessSync(path, constants.W_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Resolve the pi-ai converter through Node's ESM resolver in the running DSH
 * process. This is a resolution probe (it does not import the module); when it
 * matches the selected file it is the strongest available evidence that the
 * running process resolves to the same copy. A file-level `applied` state alone
 * is still not proof that the already-loaded module was patched.
 */
export function resolveRuntimePiAiFile() {
  try {
    if (typeof import.meta.resolve !== 'function') {
      return { file: null, error: 'import.meta.resolve is unavailable' }
    }
    const failures = []
    try {
      const url = import.meta.resolve('@earendil-works/pi-ai/api/openai-completions')
      if (typeof url === 'string' && url.startsWith('file:')) {
        return { file: fileURLToPath(url), error: null }
      }
      failures.push('subpath resolution did not return a file URL')
    } catch (error) {
      failures.push(errorText(error))
    }
    try {
      const url = import.meta.resolve('@earendil-works/pi-ai')
      if (typeof url === 'string' && url.startsWith('file:')) {
        const file = join(dirname(fileURLToPath(url)), 'api', 'openai-completions.js')
        if (existsSync(file)) return { file, error: null }
        failures.push('root resolution did not contain dist/api/openai-completions.js')
      } else {
        failures.push('root resolution did not return a file URL')
      }
    } catch (error) {
      failures.push(errorText(error))
    }
    return { file: null, error: failures.join('; ') }
  } catch (error) {
    return { file: null, error: errorText(error) }
  }
}

function candidateNodeModulesDirs() {
  const dirs = new Set()
  const addFromStart = (start) => {
    if (typeof start !== 'string' || start.trim().length === 0) return
    let dir
    try {
      dir = statSync(start).isDirectory() ? resolve(start) : dirname(resolve(start))
    } catch {
      dir = dirname(resolve(start))
    }
    for (;;) {
      const nodeModules = basename(dir) === 'node_modules' ? dir : join(dir, 'node_modules')
      if (existsSync(nodeModules)) dirs.add(nodeModules)
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
  }
  addFromStart(process.env.DSH_INSTALL_DIR)
  addFromStart(process.argv[1])
  addFromStart(process.env.DSH_PROFILE_DIR)
  addFromStart(process.resourcesPath)
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim().length > 0
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  const profile = typeof process.env.DSH_PROFILE === 'string' && process.env.DSH_PROFILE.trim().length > 0
    ? process.env.DSH_PROFILE.trim()
    : (typeof process.argv[2] === 'string' && process.argv[2].length > 0 && !process.argv[2].startsWith('-') ? process.argv[2] : null)
  if (profile !== null) {
    const profileNodeModules = join(home, 'profiles', profile, 'node_modules')
    if (existsSync(profileNodeModules)) dirs.add(profileNodeModules)
  }
  if (typeof process.env.NODE_PATH === 'string' && process.env.NODE_PATH.length > 0) {
    for (const entry of process.env.NODE_PATH.split(delimiter)) {
      if (entry.length > 0 && existsSync(entry)) dirs.add(entry)
    }
  }
  return [...dirs]
}

function scanNodeModulesForPiAi(nodeModulesDir, add) {
  add(join(nodeModulesDir, '@earendil-works', 'pi-ai', PI_AI_RELATIVE_FILE), 'node_modules')
  const pnpmDir = join(nodeModulesDir, '.pnpm')
  let entries
  try {
    entries = readdirSync(pnpmDir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('@earendil-works+pi-ai@')) continue
    add(
      join(pnpmDir, entry.name, 'node_modules', '@earendil-works', 'pi-ai', PI_AI_RELATIVE_FILE),
      'node_modules/.pnpm',
    )
  }
}

/**
 * Read-only diagnostics for the pi-ai patch (FR-12). Reports the selected
 * target, every discovered copy (including pnpm/Desktop resource candidates),
 * the running process's ESM resolution, writability, .asar packaging, and
 * whether the target file is newer than the current process. It never writes
 * a file; `applyPiAiPatch`/`revertPiAiPatch` remain the only writers.
 */
export function diagnosePiAiPatch(options = {}) {
  const stateDir = options.stateDir ?? resolveStateDir()
  const checkRuntime = options.checkRuntime !== false
  const expectApplied = options.expectApplied === true
  const autoPatchUpstream = options.autoPatchUpstream === true
  const resolved = resolvePiAiFile({ file: options.file, stateDir })
  const candidates = new Map()
  const addCandidate = (file, source) => {
    if (typeof file !== 'string' || file.length === 0) return
    const absolute = resolve(file)
    if (!existsSync(absolute)) return
    const key = realKey(absolute)
    let entry = candidates.get(key)
    if (entry === undefined) {
      entry = { file: absolute, sources: new Set() }
      candidates.set(key, entry)
    }
    entry.sources.add(source)
  }

  if (typeof options.file === 'string' && options.file.trim().length > 0) {
    const configured = resolve(options.file.trim())
    let direct = configured
    try {
      if (statSync(configured).isDirectory()) direct = join(configured, PI_AI_RELATIVE_FILE)
    } catch {
      // Keep the literal path; addCandidate will omit it if it does not exist.
    }
    addCandidate(direct, 'config')
  }
  const state = readState(stateDir)
  if (state !== null && typeof state.lastFile === 'string' && state.lastFile.length > 0) {
    addCandidate(state.lastFile, 'state')
  }
  for (const nodeModulesDir of candidateNodeModulesDirs()) scanNodeModulesForPiAi(nodeModulesDir, addCandidate)
  if (typeof process.resourcesPath === 'string' && process.resourcesPath.length > 0) {
    for (const relative of ['app.asar/node_modules', 'app/node_modules', 'app.asar.unpacked/node_modules']) {
      addCandidate(
        join(process.resourcesPath, relative, '@earendil-works', 'pi-ai', PI_AI_RELATIVE_FILE),
        'desktop-resources',
      )
    }
  }
  if (resolved.file !== null) addCandidate(resolved.file, resolved.source ?? 'selected')

  let runtime = { file: null, error: null }
  if (checkRuntime) {
    runtime = resolveRuntimePiAiFile()
    if (runtime.file !== null) addCandidate(runtime.file, 'runtime-resolution')
  }

  const copies = []
  for (const entry of candidates.values()) {
    const description = describePiAiFile(entry.file, [...entry.sources][0] ?? 'diagnostic')
    let info = { state: 'error', origin: null }
    try {
      info = inspectPiAiPatch(entry.file)
    } catch {
      // Keep the error state for an unreadable candidate.
    }
    const selected = resolved.file !== null && samePiAiFile(entry.file, resolved.file)
    copies.push({
      file: description.file,
      packageDir: description.packageDir,
      version: description.version,
      sources: [...entry.sources],
      source: selected ? (resolved.source ?? 'selected') : [...entry.sources][0],
      selected,
      state: info.state,
      origin: info.origin,
      insideAsar: isInsideAsar(description.file),
      fileWritable: canWrite(description.file),
      directoryWritable: canWrite(dirname(description.file)),
    })
  }
  copies.sort((left, right) => Number(right.selected) - Number(left.selected) || left.file.localeCompare(right.file))
  const selectedCopy = copies.find((copy) => copy.selected) ?? null

  const runtimeInfo = {
    file: runtime.file,
    error: runtime.error,
    matchesSelected: null,
    state: null,
    origin: null,
  }
  if (runtime.file !== null) {
    const runtimeCopy = copies.find((copy) => samePiAiFile(copy.file, runtime.file))
    if (runtimeCopy !== undefined) {
      runtimeInfo.state = runtimeCopy.state
      runtimeInfo.origin = runtimeCopy.origin
    } else {
      try {
        const info = inspectPiAiPatch(runtime.file)
        runtimeInfo.state = info.state
        runtimeInfo.origin = info.origin
      } catch {
        // Keep the resolution path and unknown state.
      }
    }
    runtimeInfo.matchesSelected = selectedCopy !== null && samePiAiFile(runtime.file, selectedCopy.file)
  }

  const target = {
    file: null,
    packageDir: null,
    version: null,
    source: null,
    state: 'not-found',
    origin: null,
    insideAsar: false,
    fileWritable: null,
    directoryWritable: null,
    modifiedAfterProcessStart: null,
    mtimeMs: null,
  }
  if (selectedCopy !== null) {
    let mtimeMs = null
    try {
      mtimeMs = statSync(selectedCopy.file).mtimeMs
    } catch {
      // Leave mtime unknown.
    }
    const startedAt = Date.now() - process.uptime() * 1000
    Object.assign(target, {
      file: selectedCopy.file,
      packageDir: selectedCopy.packageDir,
      version: selectedCopy.version,
      source: selectedCopy.source,
      state: selectedCopy.state,
      origin: selectedCopy.origin,
      insideAsar: selectedCopy.insideAsar,
      fileWritable: selectedCopy.fileWritable,
      directoryWritable: selectedCopy.directoryWritable,
      modifiedAfterProcessStart: mtimeMs === null ? null : mtimeMs > startedAt,
      mtimeMs,
    })
  }

  const warnings = []
  if (selectedCopy === null) {
    warnings.push('Could not locate @earendil-works/pi-ai. Set upstreamPiAiFile to the installed dist/api/openai-completions.js.')
  } else {
    if (expectApplied && selectedCopy.state !== 'applied') {
      if (selectedCopy.state === 'missing') {
        warnings.push(autoPatchUpstream
          ? 'textContentCompat is on but the pi-ai patch is still missing after the automatic attempt. Run "node scripts/patch-pi-ai.mjs apply" or inspect the plugin log.'
          : 'textContentCompat is on but the pi-ai patch is not applied. Run "node scripts/patch-pi-ai.mjs apply" or set autoPatchUpstream: true, then reload/restart DSH.')
      } else if (selectedCopy.state === 'unsupported') {
        warnings.push('The installed pi-ai has an unrecognized layout; the file was not modified. Update this plugin or apply the patch manually.')
      }
    }
    if (copies.length > 1) warnings.push(`Found ${copies.length} pi-ai copies; only the selected copy is managed.`)
    if (selectedCopy.insideAsar) {
      warnings.push('The selected pi-ai file is inside a .asar archive; in-place patching or runtime loading may not behave like a normal file. This is not verified on Windows Desktop.')
    }
    if (selectedCopy.fileWritable === false) warnings.push('The selected pi-ai file is not writable by this process.')
    if (selectedCopy.modifiedAfterProcessStart === true) {
      warnings.push('The selected pi-ai file was modified after this DSH process started; restart DSH to be sure the running process uses this copy.')
    }
    if (checkRuntime) {
      if (runtimeInfo.file === null) {
        warnings.push(`Runtime pi-ai resolution could not be verified: ${runtimeInfo.error ?? 'unavailable'}. File status alone does not prove the running process loaded this copy.`)
      } else if (runtimeInfo.matchesSelected === false) {
        warnings.push(`Runtime pi-ai resolution points to another copy: ${runtimeInfo.file}. The selected file may not be the one the running process uses.`)
      }
    }
  }

  return {
    selected: selectedCopy,
    copies,
    runtime: runtimeInfo,
    target,
    tried: resolved.tried ?? [],
    processStartedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    warnings,
  }
}
