import fs from 'node:fs/promises'
import path from 'node:path'
import { RepoLensError } from '../core/errors.ts'
import { type ReadFailure, readRegularFile, readTextWithin } from '../core/fs.ts'
import { isRecord, parseJson, parseJsonc } from '../core/parse.ts'
import { repositoryRoot } from '../facts/git.ts'
import type { ConfigSource, LoadedConfig, Plugin, ScanWarning } from '../types.ts'
import { isWithin, normalizeRelative, toPosix } from '../utils/paths.ts'
import { validatePlugin } from './plugins.ts'
import { validateConfig } from './validate.ts'

/** The project configuration file, looked up in the scanned directory and the repository root. */
export const PROJECT_CONFIG_FILE = 'repolens.config.json'
/** Largest configuration file RepoLens reads. */
export const MAX_CONFIG_BYTES = 256 * 1024
/** package.json is read whole to find its "repolens" key; the manifest detector uses the same limit. */
const MAX_PACKAGE_JSON_BYTES = 1024 * 1024

const REASONS: Record<Exclude<ReadFailure, 'missing'>, string> = {
  'outside-root': 'is a symbolic link to a file outside the scanned directory',
  'not-a-file': 'is not a regular file',
  'too-large': `is larger than ${MAX_CONFIG_BYTES / 1024} KB`,
  binary: 'is not a text file',
  unreadable: "couldn't be read",
}

function unusable(source: ConfigSource, label: string, message: string, detail?: string): LoadedConfig {
  return {
    source,
    label,
    config: {},
    warnings: [
      { kind: 'config', ...(source.file ? { file: source.file } : {}), message, ...(detail ? { detail } : {}) },
    ],
  }
}

/** An absolute path says where things are on a machine, so messages only show its last part. */
function withoutDirectory(name: string): string {
  return path.isAbsolute(name) ? path.basename(name) : name
}

interface PluginFile {
  read: Awaited<ReturnType<typeof readRegularFile>>
  /** How messages name the file: never an absolute path. */
  label: string
  /** Its path from the scanned directory, for a repository's own plugin. */
  file?: string
}

/**
 * Read the plugin files a configuration names. A plugin RepoLens can't use is
 * left out with a warning, like any other invalid setting.
 */
async function withPlugins(loaded: LoadedConfig, open: (name: string) => Promise<PluginFile>): Promise<LoadedConfig> {
  const plugins: Plugin[] = []
  const warnings: ScanWarning[] = []
  for (const name of loaded.config.plugins ?? []) {
    const { read, label, file } = await open(name)
    const warn = (message: string, detail?: string) =>
      warnings.push({ kind: 'config', ...(file ? { file } : {}), message, ...(detail ? { detail } : {}) })
    if (!read.ok) {
      const reason =
        read.reason === 'missing'
          ? "doesn't exist"
          : read.reason === 'outside-root'
            ? 'is outside the directory of that configuration'
            : REASONS[read.reason]
      warn(`The plugin ${label} of ${loaded.label} ${reason}; it was ignored`)
      continue
    }
    let raw: unknown
    try {
      raw = parseJsonc(read.text)
    } catch (error) {
      warn(`Couldn't parse the plugin ${label}; it was ignored`, (error as Error).message)
      continue
    }
    const result = validatePlugin(raw, label, file)
    warnings.push(...result.warnings)
    if (result.plugin) plugins.push(result.plugin)
  }
  return {
    ...loaded,
    warnings: [...loaded.warnings, ...warnings],
    ...(plugins.length > 0 ? { plugins } : {}),
  }
}

async function packageJsonConfig(root: string): Promise<{ found: false } | { found: true; value: unknown }> {
  const read = await readTextWithin(root, 'package.json', MAX_PACKAGE_JSON_BYTES)
  if (!read.ok) return { found: false }
  try {
    // A broken package.json is reported by the manifest detector.
    const manifest = parseJson(read.text)
    return isRecord(manifest) && Object.hasOwn(manifest, 'repolens')
      ? { found: true, value: manifest.repolens }
      : { found: false }
  } catch {
    return { found: false }
  }
}

/**
 * The configuration in `root` (a real path): `repolens.config.json`, or else
 * the "repolens" key of its package.json. Null when it has neither. `shown`
 * names a file of that directory as seen from the scanned directory.
 */
async function loadConfigIn(root: string, shown: (name: string) => string): Promise<LoadedConfig | null> {
  const file = shown(PROJECT_CONFIG_FILE)
  const source: ConfigSource = { kind: 'project', file }
  // The repository may not be trusted: its plugins must be inside it, like every file it can make RepoLens read.
  const openPlugin = async (name: string): Promise<PluginFile> => {
    const relative = normalizeRelative(name)
    const read = await readTextWithin(root, name, MAX_CONFIG_BYTES)
    return relative === null
      ? { read, label: withoutDirectory(name) }
      : { read, label: shown(relative), file: shown(relative) }
  }
  const label = file
  const read = await readTextWithin(root, PROJECT_CONFIG_FILE, MAX_CONFIG_BYTES)
  if (read.ok) {
    let raw: unknown
    try {
      raw = parseJsonc(read.text)
    } catch (error) {
      return unusable(source, label, `Couldn't parse ${label}; its settings were ignored`, (error as Error).message)
    }
    const loaded = validateConfig(raw, source, label)
    if ((await packageJsonConfig(root)).found) {
      loaded.warnings.push({
        kind: 'config',
        file: shown('package.json'),
        message: `The "repolens" key in ${shown('package.json')} was ignored: ${label} takes precedence`,
      })
    }
    return withPlugins(loaded, openPlugin)
  }
  if (read.reason !== 'missing') {
    return unusable(source, label, `${label} ${REASONS[read.reason]}; it was ignored`)
  }
  const fromPackage = await packageJsonConfig(root)
  if (!fromPackage.found) return null
  const loaded = validateConfig(
    fromPackage.value,
    { kind: 'project', file: shown('package.json') },
    `the "repolens" key of ${shown('package.json')}`,
  )
  return withPlugins(loaded, openPlugin)
}

/**
 * The scanned directory's own configuration: `repolens.config.json`, or else
 * the "repolens" key of its package.json. Null when it has neither. Never
 * throws: the repository may not be trusted, so a file RepoLens can't use is
 * ignored with a warning. The file must resolve inside `root`.
 */
export async function loadProjectConfig(dir: string): Promise<LoadedConfig | null> {
  let root: string
  try {
    root = await fs.realpath(dir)
  } catch {
    return null
  }
  return loadConfigIn(root, (name) => name)
}

/**
 * The project configuration files for a scan, lowest precedence first: the
 * Git repository root's, when the scanned directory is below it, then the
 * scanned directory's own. Nothing above the repository root is read, and
 * the root's file must resolve inside the repository. Never throws.
 */
export async function loadProjectConfigs(dir: string): Promise<LoadedConfig[]> {
  let root: string
  try {
    root = await fs.realpath(dir)
  } catch {
    return []
  }
  const layers: LoadedConfig[] = []
  const repository = await repositoryRoot(root)
  if (repository !== null && repository !== root) {
    const up = toPosix(path.relative(root, repository))
    const parent = await loadConfigIn(repository, (name) => `${up}/${name}`)
    if (parent) layers.push({ ...parent, ignorePrefix: toPosix(path.relative(repository, root)) })
  }
  const own = await loadConfigIn(root, (name) => name)
  if (own) layers.push(own)
  return layers
}

/**
 * Read a configuration file the user chose (--config, the user config file).
 * Symbolic links are followed: dotfile managers link these files. Throws
 * RepoLensError INVALID_CONFIG when the file is missing, unreadable or not
 * JSON; invalid settings only produce warnings. `label` names the file in
 * those warnings, which end up in JSON output, so it must not be an absolute
 * path; `shown` names it in errors (default: `label`).
 */
export async function loadConfigFile(
  file: string,
  source: ConfigSource,
  label: string,
  shown: string = label,
): Promise<LoadedConfig> {
  let real: string
  try {
    real = await fs.realpath(file)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new RepoLensError('INVALID_CONFIG', `Config file not found: ${shown}`)
    }
    throw new RepoLensError('INVALID_CONFIG', `Couldn't read config file ${shown}`, code)
  }
  const read = await readRegularFile(real, MAX_CONFIG_BYTES)
  if (!read.ok) {
    const reason = read.reason === 'missing' ? "couldn't be read" : REASONS[read.reason]
    throw new RepoLensError('INVALID_CONFIG', `Config file ${shown} ${reason}`, read.detail)
  }
  let raw: unknown
  try {
    raw = parseJsonc(read.text)
  } catch (error) {
    throw new RepoLensError('INVALID_CONFIG', `Couldn't parse config file ${shown}: ${(error as Error).message}`)
  }
  return withPlugins(validateConfig(raw, source, label), async (name) => {
    const target = path.resolve(path.dirname(file), name)
    const shownName = withoutDirectory(name)
    try {
      return { read: await readRegularFile(await fs.realpath(target), MAX_CONFIG_BYTES), label: shownName }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      const reason = code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable'
      return { read: { ok: false, reason }, label: shownName }
    }
  })
}

type Env = Readonly<Record<string, string | undefined>>

/**
 * Where the user config file lives: $REPOLENS_CONFIG, else
 * $XDG_CONFIG_HOME/repolens/config.json, else %APPDATA%\repolens\config.json
 * on Windows, else ~/.config/repolens/config.json. Undefined when none of
 * those variables is set.
 */
export function userConfigPath(env: Env, platform: NodeJS.Platform, cwd: string): string | undefined {
  if (env.REPOLENS_CONFIG) return path.resolve(cwd, env.REPOLENS_CONFIG)
  const xdg = env.XDG_CONFIG_HOME
  if (xdg && path.isAbsolute(xdg)) return path.join(xdg, 'repolens', 'config.json')
  if (platform === 'win32' && env.APPDATA) return path.join(env.APPDATA, 'repolens', 'config.json')
  const home = env.HOME || (platform === 'win32' ? env.USERPROFILE : undefined)
  return home ? path.join(home, '.config', 'repolens', 'config.json') : undefined
}

/** A path for messages, with the home directory shown as "~". */
export function tildePath(file: string, env: Env): string {
  const home = env.HOME || env.USERPROFILE
  if (!home || !path.isAbsolute(home) || !isWithin(home, file)) return file
  const rest = path.relative(home, file)
  return rest === '' ? '~' : `~${path.sep}${rest}`
}

/**
 * The user config file, or null when there is none at the default location.
 * A file named by $REPOLENS_CONFIG must exist.
 */
export async function loadUserConfig(env: Env, platform: NodeJS.Platform, cwd: string): Promise<LoadedConfig | null> {
  const file = userConfigPath(env, platform, cwd)
  if (!file) return null
  const shown = tildePath(file, env)
  if (!env.REPOLENS_CONFIG) {
    try {
      await fs.lstat(file)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') return null
    }
  }
  return loadConfigFile(file, { kind: 'user' }, 'your user config', shown)
}
