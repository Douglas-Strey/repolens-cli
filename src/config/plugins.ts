/**
 * Plugins: JSON files that teach RepoLens to recognize more technologies.
 *
 * A plugin is data. Nothing in it is executed, imported or compiled as a
 * regular expression: it holds names to look up and file patterns for the same
 * linear-time glob matcher workspace patterns use. A scanned repository can
 * bring its own, so every field is checked here, and what a definition may add
 * is decided in src/detectors/plugins.ts.
 */
import { isRecord } from '../core/parse.ts'
import type {
  ConfigCategory,
  Framework,
  Plugin,
  PluginConfigFile,
  PluginFramework,
  PluginImage,
  PluginTool,
  PluginToolKind,
  ScanWarning,
  ServiceKind,
} from '../types.ts'
import { findCredentialPattern } from '../utils/redact.ts'
import { closestMatch } from '../utils/suggest.ts'
import { cleanUntrusted } from '../utils/text.ts'
import { quoted } from './validate.ts'

/** Definitions read from each list of a plugin; the rest are dropped with a warning. */
export const MAX_PLUGIN_ENTRIES = 100
/** Strings in one list of a definition (`dependencies`, `configs`, …). */
const MAX_VALUES = 50
const MAX_NAME_LENGTH = 80
const MAX_DESCRIPTION_LENGTH = 120
const MAX_PATTERN_LENGTH = 200

const FRAMEWORK_CATEGORIES: readonly Framework['category'][] = [
  'frontend',
  'backend',
  'fullstack',
  'mobile',
  'desktop',
  'static-site',
  'library',
]
const ECOSYSTEMS: readonly Framework['ecosystem'][] = ['node', 'go']
const TOOL_KINDS: readonly PluginToolKind[] = [
  'build',
  'bundler',
  'compiler',
  'task-runner',
  'test',
  'e2e',
  'linter',
  'formatter',
  'typechecker',
  'git-hooks',
  'other',
]
const SERVICE_KINDS: readonly ServiceKind[] = [
  'database',
  'cache',
  'queue',
  'storage',
  'search',
  'mail',
  'proxy',
  'observability',
  'app',
  'other',
]
const CONFIG_CATEGORIES: readonly ConfigCategory[] = [
  'package',
  'workspace',
  'runtime',
  'typescript',
  'framework',
  'build',
  'test',
  'lint',
  'format',
  'docker',
  'ci',
  'environment',
  'git',
  'editor',
  'deploy',
  'database',
  'other',
]

const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/
/** npm package, Go module or Python distribution. */
const DEPENDENCY = /^@?[A-Za-z0-9][A-Za-z0-9._~/-]{0,213}$/
/** Image repository, without a tag or digest; a registry host may have a port. */
const IMAGE = /^[a-z0-9][a-z0-9._-]*(?::\d{1,5}(?=\/))?(?:\/[a-z0-9][a-z0-9._-]*)*$/
const FIELD = /^[A-Za-z0-9@][A-Za-z0-9@/._-]{0,99}$/

/** What is wrong with a value, or null when it can be used. */
type Check = (value: unknown) => string | null

/** Names end up in every output: one printable line, short, and never something shaped like a credential. */
function printable(max: number): Check {
  return (value) => {
    if (typeof value !== 'string' || value.trim() === '') return 'must be a non-empty string'
    if (value.length > max) return `is limited to ${max} characters`
    if (cleanUntrusted(value, { oneLine: true }) !== value) return 'must be one line of printable text'
    if (findCredentialPattern(value) !== null) return 'looks like a credential'
    return null
  }
}

function matching(pattern: RegExp, requirement: string): Check {
  return (value) =>
    typeof value === 'string' && pattern.test(value) && findCredentialPattern(value) === null ? null : requirement
}

function oneOf(values: readonly string[]): Check {
  return (value) => (values.includes(value as string) ? null : `must be one of: ${values.join(', ')}`)
}

/**
 * A config file pattern, relative to a package directory: the directory part
 * is literal and only the file name may use `*`, `?` and `{a,b}`.
 */
const configPattern: Check = (value) => {
  const problem = printable(MAX_PATTERN_LENGTH)(value)
  if (problem !== null) return problem
  const pattern = value as string
  if (pattern.includes('\\') || pattern.startsWith('/') || pattern.split('/').some((part) => /^\.{0,2}$/.test(part))) {
    return 'must be a path relative to a package, like "acme.config.json" or ".acme/config.*"'
  }
  const slash = pattern.lastIndexOf('/')
  if (/[*?{}]/.test(pattern.slice(0, Math.max(slash, 0)))) return 'can only use wildcards in the file name'
  // "*" alone would report every file of every package.
  if (!/[A-Za-z0-9]/.test(pattern.slice(slash + 1))) return 'must name a file, not only wildcards'
  return null
}

function listOf(check: Check): Check {
  return (value) => {
    if (!Array.isArray(value) || value.length === 0) return 'must be a non-empty list of strings'
    if (value.length > MAX_VALUES) return `is limited to ${MAX_VALUES} entries`
    for (const [index, item] of value.entries()) {
      const problem = check(item)
      if (problem !== null) return `entry ${index + 1} ${problem}`
    }
    return null
  }
}

const id = matching(ID, 'must be lowercase letters, digits, ".", "_" or "-", like "acme-ui"')
const name = printable(MAX_NAME_LENGTH)
const dependencies = listOf(matching(DEPENDENCY, 'must be a package or module name'))
const configs = listOf(configPattern)

interface EntrySpec {
  fields: Readonly<Record<string, Check>>
  required: readonly string[]
  /** At least one of these says how the technology is found. */
  signals?: readonly string[]
}

type ListName = 'frameworks' | 'tools' | 'images' | 'configFiles'

const LISTS: Readonly<Record<ListName, EntrySpec>> = {
  frameworks: {
    fields: { id, name, category: oneOf(FRAMEWORK_CATEGORIES), ecosystem: oneOf(ECOSYSTEMS), dependencies, configs },
    required: ['id', 'name', 'category'],
    signals: ['dependencies', 'configs'],
  },
  tools: {
    fields: {
      id,
      name,
      kind: oneOf(TOOL_KINDS),
      dependencies,
      pythonPackages: dependencies,
      configs,
      packageJsonFields: listOf(matching(FIELD, 'must be a top-level package.json key')),
    },
    required: ['id', 'name', 'kind'],
    signals: ['dependencies', 'pythonPackages', 'configs', 'packageJsonFields'],
  },
  images: {
    // `name` and `kind` are only needed for a technology RepoLens doesn't know (see detectors/plugins.ts).
    fields: {
      id,
      name,
      kind: oneOf(SERVICE_KINDS),
      images: listOf(matching(IMAGE, 'must be a lowercase image name without a tag, like "acme/postgres"')),
    },
    required: ['id', 'images'],
  },
  configFiles: {
    fields: {
      pattern: configPattern,
      category: oneOf(CONFIG_CATEGORIES),
      description: printable(MAX_DESCRIPTION_LENGTH),
    },
    required: ['pattern', 'category', 'description'],
  },
}

const TOP_KEYS = ['$schema', 'name', ...Object.keys(LISTS)]

/** What is wrong with a definition, or null. Values are never quoted: they come from the file. */
function entryProblem(entry: Record<string, unknown>, spec: EntrySpec): string | null {
  for (const key of spec.required) if (entry[key] === undefined) return `"${key}" is required`
  for (const [key, check] of Object.entries(spec.fields)) {
    if (entry[key] === undefined) continue
    const problem = check(entry[key])
    if (problem !== null) return `"${key}" ${problem}`
  }
  if (spec.signals && !spec.signals.some((key) => entry[key] !== undefined)) {
    return `it needs at least one of: ${spec.signals.join(', ')}`
  }
  return null
}

export interface ValidatedPlugin {
  /** Null when the file is not a usable plugin at all. */
  plugin: Plugin | null
  warnings: ScanWarning[]
}

/**
 * Check a parsed plugin file. Definitions RepoLens can't use are dropped with
 * a warning and the others still apply, so a plugin written for a newer
 * RepoLens works with this one. `label` names the file in messages; `file` is
 * its path relative to the scanned directory, for a repository's own plugin.
 */
export function validatePlugin(raw: unknown, label: string, file?: string): ValidatedPlugin {
  const warnings: ScanWarning[] = []
  const warn = (message: string) => warnings.push({ kind: 'config', ...(file ? { file } : {}), message })
  if (!isRecord(raw)) {
    warn(`The plugin ${label} must contain a JSON object; it was ignored`)
    return { plugin: null, warnings }
  }
  const nameProblem = name(raw.name)
  if (nameProblem !== null) {
    warn(`The plugin ${label} was ignored: "name" ${nameProblem}`)
    return { plugin: null, warnings }
  }
  const unknownKeys = (value: Record<string, unknown>, known: readonly string[], where: string) => {
    for (const key of Object.keys(value)) {
      if (known.includes(key)) continue
      const suggestion = closestMatch(key, known)
      warn(`Unknown setting ${quoted(key)} in ${where}${suggestion ? ` (did you mean "${suggestion}"?)` : ''}`)
    }
  }
  unknownKeys(raw, TOP_KEYS, `the plugin ${label}`)

  const read = <T>(list: ListName): T[] => {
    const value = raw[list]
    if (value === undefined) return []
    if (!Array.isArray(value)) {
      warn(`"${list}" in the plugin ${label} must be a list; it was ignored`)
      return []
    }
    if (value.length > MAX_PLUGIN_ENTRIES) {
      warn(`"${list}" in the plugin ${label} has more than ${MAX_PLUGIN_ENTRIES} entries; the rest were ignored`)
    }
    const spec = LISTS[list]
    const known = Object.keys(spec.fields)
    const out: T[] = []
    for (const [index, entry] of value.slice(0, MAX_PLUGIN_ENTRIES).entries()) {
      const where = `entry ${index + 1} of "${list}" in the plugin ${label}`
      if (!isRecord(entry)) {
        warn(`Ignored ${where}: it must be an object`)
        continue
      }
      unknownKeys(entry, known, where)
      const problem = entryProblem(entry, spec)
      if (problem !== null) {
        warn(`Ignored ${where}: ${problem}`)
        continue
      }
      // Only known keys go on, in a fixed order.
      out.push(Object.fromEntries(known.flatMap((key) => (entry[key] === undefined ? [] : [[key, entry[key]]]))) as T)
    }
    return out
  }

  return {
    plugin: {
      name: raw.name as string,
      ...(file ? { file } : {}),
      frameworks: read<PluginFramework>('frameworks'),
      tools: read<PluginTool>('tools'),
      images: read<PluginImage>('images'),
      configFiles: read<PluginConfigFile>('configFiles'),
    },
    warnings,
  }
}
