/**
 * What the plugins of a scan add to the built-in tables. Plugins only add: a
 * definition that reuses a built-in id or image is dropped with a warning, so
 * neither a mistake nor a hostile repository can change what RepoLens already
 * recognizes.
 */
import type { Plugin, PluginConfigFile, PluginDefinitions, PluginFramework, PluginTool, ScanWarning } from '../types.ts'
import { BUILD_TOOLS } from './build.ts'
import { FRAMEWORKS, NET_HTTP } from './frameworks.ts'
import { ORMS } from './knowledge/databases.ts'
import { IMAGE_RULES, type ImageTechnology, imageRepository, recognizeImage } from './knowledge/images.ts'
import { LINT_TOOLS } from './linting.ts'
import { TEST_TOOLS } from './testing.ts'

/**
 * File patterns all plugins of a scan may add. Each one is tested against the
 * files of every package directory, so this bounds the work a repository's own
 * plugin can cause.
 */
export const MAX_PLUGIN_PATTERNS = 200

export const NO_PLUGINS: PluginDefinitions = Object.freeze({
  frameworks: [],
  tools: [],
  images: new Map(),
  configFiles: [],
})

const FRAMEWORK_IDS: ReadonlySet<string> = new Set([...FRAMEWORKS.map((spec) => spec.id), NET_HTTP.id])
const TOOL_IDS: ReadonlySet<string> = new Set(
  [...TEST_TOOLS, ...LINT_TOOLS, ...BUILD_TOOLS, ...ORMS].map((spec) => spec.id),
)
const TECHNOLOGIES: ReadonlyMap<string, ImageTechnology> = new Map(
  IMAGE_RULES.map(({ id, name, kind }) => [id, { id, name, kind }]),
)

/** Definitions compared as text: the validator writes every plugin's keys in the same order. */
function sameDefinitions(a: Plugin, b: Plugin): boolean {
  const text = ({ file: _file, ...plugin }: Plugin) => JSON.stringify(plugin)
  return text(a) === text(b)
}

/**
 * Combine plugins, highest trust first (the user's own before the
 * repository's): the first definition of an id or image wins.
 */
export function resolvePlugins(plugins: readonly Plugin[]): {
  definitions: PluginDefinitions
  /** The plugins that applied. */
  applied: Plugin[]
  warnings: ScanWarning[]
} {
  if (plugins.length === 0) return { definitions: NO_PLUGINS, applied: [], warnings: [] }
  const warnings: ScanWarning[] = []
  const applied = new Map<string, Plugin>()
  const frameworks = new Map<string, PluginFramework>()
  const tools = new Map<string, PluginTool>()
  const technologies = new Map<string, ImageTechnology>()
  const images = new Map<string, ImageTechnology>()
  const configFiles: PluginConfigFile[] = []
  let patterns = 0

  for (const plugin of plugins) {
    const warn = (message: string) =>
      warnings.push({ kind: 'config', ...(plugin.file ? { file: plugin.file } : {}), message })
    const existing = applied.get(plugin.name)
    if (existing) {
      // A team's plugin in both the user config and the project is fine; two different ones are a mix-up.
      if (!sameDefinitions(existing, plugin)) {
        warn(`Ignored a second plugin named "${plugin.name}" with other definitions`)
      }
      continue
    }
    applied.set(plugin.name, plugin)
    const source = `the plugin "${plugin.name}"`

    /** False, once per plugin, when the pattern budget is used up. */
    let overBudget = false
    const spend = (count: number): boolean => {
      if (patterns + count > MAX_PLUGIN_PATTERNS) {
        if (!overBudget) {
          warn(
            `Plugins can add at most ${MAX_PLUGIN_PATTERNS} file patterns; some definitions of ${source} were ignored`,
          )
        }
        overBudget = true
        return false
      }
      patterns += count
      return true
    }
    const add = <T extends { id: string; configs?: readonly string[] }>(
      what: string,
      target: Map<string, T>,
      builtIn: ReadonlySet<string>,
      entry: T,
    ) => {
      if (builtIn.has(entry.id)) warn(`Ignored the ${what} "${entry.id}" of ${source}: RepoLens already detects it`)
      else if (target.has(entry.id)) warn(`Ignored the ${what} "${entry.id}" of ${source}: it is defined twice`)
      else if (spend(entry.configs?.length ?? 0)) target.set(entry.id, entry)
    }
    for (const entry of plugin.frameworks) add('framework', frameworks, FRAMEWORK_IDS, entry)
    for (const entry of plugin.tools) add('tool', tools, TOOL_IDS, entry)

    for (const entry of plugin.images) {
      // `"id": "postgresql"` says a team's own image is PostgreSQL; its name and kind are the built-in ones.
      let technology = TECHNOLOGIES.get(entry.id) ?? technologies.get(entry.id)
      if (!technology) {
        if (entry.name === undefined || entry.kind === undefined) {
          warn(`Ignored the image "${entry.id}" of ${source}: a new technology needs "name" and "kind"`)
          continue
        }
        technology = { id: entry.id, name: entry.name, kind: entry.kind }
        technologies.set(entry.id, technology)
      }
      for (const image of entry.images) {
        const repository = imageRepository(image)
        if (recognizeImage(repository))
          warn(`Ignored an image of "${entry.id}" in ${source}: RepoLens already recognizes it`)
        else if (!images.has(repository)) images.set(repository, technology)
      }
    }
    for (const entry of plugin.configFiles) if (spend(1)) configFiles.push(entry)
  }

  return {
    definitions: { frameworks: [...frameworks.values()], tools: [...tools.values()], images, configFiles },
    applied: [...applied.values()],
    warnings,
  }
}
