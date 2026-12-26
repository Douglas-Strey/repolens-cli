import fs from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadConfigFile, loadProjectConfig, loadProjectConfigs } from '../../src/config/load.ts'
import { MAX_PLUGIN_ENTRIES, validatePlugin } from '../../src/config/plugins.ts'
import { MAX_CONFIG_PLUGINS, validateConfig } from '../../src/config/validate.ts'
import { MAX_PLUGIN_PATTERNS, NO_PLUGINS, resolvePlugins } from '../../src/detectors/plugins.ts'
import type { Plugin, ScanResult } from '../../src/types.ts'
import {
  canSymlink,
  expectNoPath,
  gitInit,
  makeProject,
  makeTempDir,
  runCli,
  SECRET_SENTINEL,
  scanDir,
  timeBudget,
} from '../helpers.ts'

const symlinkOnly = process.platform !== 'win32' && canSymlink ? it : it.skip

const FRAMEWORK = { id: 'acme-web', name: 'Acme Web', category: 'fullstack', dependencies: ['@acme/web'] }
const PLUGIN = {
  $schema: 'https://unpkg.com/@douglas-strey/repolens/schema/plugin.schema.json',
  name: 'acme',
  frameworks: [{ ...FRAMEWORK, configs: ['acme.config.{js,ts}'] }],
  tools: [
    { id: 'acme-check', name: 'Acme Check', kind: 'linter', packageJsonFields: ['acmecheck'] },
    { id: 'acme-pack', name: 'Acme Pack', kind: 'bundler', pythonPackages: ['acme-pack'] },
    { id: 'acme-spec', name: 'Acme Spec', kind: 'test', dependencies: ['@acme/spec'] },
  ],
  images: [
    { id: 'postgresql', images: ['registry.acme.dev/platform/pg'] },
    { id: 'acme-queue', name: 'Acme Queue', kind: 'queue', images: ['acme-queue'] },
  ],
  configFiles: [{ pattern: '.acme/deploy.json', category: 'deploy', description: 'Acme deployment' }],
}

const PROJECT = {
  'package.json': JSON.stringify({
    name: 'shop',
    dependencies: { '@acme/web': '^3.1.0', express: '^5.0.0' },
    devDependencies: { '@acme/spec': '^1.0.0' },
    acmecheck: {},
  }),
  'requirements.txt': 'acme-pack==2.0.0\n',
  'acme.config.ts': 'export default {}\n',
  '.acme/deploy.json': '{}',
  'compose.yaml':
    'services:\n  db:\n    image: registry.acme.dev/platform/pg:17\n  jobs:\n    image: ghcr.io/acme/acme-queue:2\n  cache:\n    image: redis:8\n',
}

function project(plugin: unknown, extra: Record<string, string> = {}): Promise<string> {
  return makeProject({
    ...PROJECT,
    'repolens.config.json': JSON.stringify({ plugins: ['tools/acme.json'] }),
    'tools/acme.json': typeof plugin === 'string' ? plugin : JSON.stringify(plugin),
    ...extra,
  })
}

const messages = (value: { warnings: ReadonlyArray<{ message: string }> }) => value.warnings.map((w) => w.message)
const configWarnings = (result: ScanResult) =>
  result.meta.warnings.filter((warning) => warning.kind === 'config').map((warning) => warning.message)

function check(raw: unknown): string[] {
  return messages(validatePlugin(raw, 'p.json'))
}

/** The problem reported for one definition added to an otherwise empty plugin. */
function problem(list: string, entry: unknown): string | undefined {
  return check({ name: 'p', [list]: [entry] })[0]?.replace(`Ignored entry 1 of "${list}" in the plugin p.json: `, '')
}

function plugin(raw: Record<string, unknown>): Plugin {
  const result = validatePlugin(raw, 'p.json')
  expect(result.warnings).toEqual([])
  return result.plugin as Plugin
}

describe('a scan with a plugin', () => {
  it('recognizes what the plugin describes, next to the built-in detections', async () => {
    const result = await scanDir(await project(PLUGIN))
    expect(configWarnings(result)).toEqual([])
    expect(result.frameworks.map((framework) => framework.id)).toEqual(['acme-web', 'express'])
    expect(result.frameworks[0]).toEqual({
      id: 'acme-web',
      name: 'Acme Web',
      version: '3.1.0',
      category: 'fullstack',
      ecosystem: 'node',
      packages: ['.'],
      confidence: 'high',
      evidence: ['dependency @acme/web@^3.1.0 in package.json', 'config file acme.config.ts'],
    })
    expect(result.linting.tools).toMatchObject([{ id: 'acme-check', kind: 'linter' }])
    expect(result.build.tools).toMatchObject([{ id: 'acme-pack', kind: 'bundler', version: '2.0.0' }])
    expect(result.testing.tools).toMatchObject([{ id: 'acme-spec', kind: 'test', version: '1.0.0' }])
    expect(result.services.services.map(({ name, kind, technology }) => [name, kind, technology?.name])).toEqual([
      ['cache', 'cache', 'Redis'],
      ['db', 'database', 'PostgreSQL'],
      ['jobs', 'queue', 'Acme Queue'],
    ])
    expect(Object.keys(result.services.services[1] ?? {})).toEqual(Object.keys(result.services.services[0] ?? {}))
    // A team's own image of a known database counts as that database.
    expect(result.databases.databases.map((database) => database.id)).toEqual(['postgresql', 'redis'])
    expect(result.configFiles).toContainEqual({
      path: '.acme/deploy.json',
      category: 'deploy',
      description: 'Acme deployment',
    })
  })

  it('says so in meta.config, the terminal and repolens config', async () => {
    const dir = await project(PLUGIN)
    const result = await scanDir(dir)
    expect(result.meta.config).toEqual({
      sources: [{ kind: 'project', file: 'repolens.config.json' }],
      settings: {},
      plugins: [{ name: 'acme', file: 'tools/acme.json' }],
    })
    expect((await runCli([], { cwd: dir })).stdout).toContain('Configured by repolens.config.json: 1 plugin.')
    const shown = await runCli(['config'], { cwd: dir })
    expect(shown.stdout).toContain('acme  tools/acme.json · 1 framework, 3 tools, 2 image technologies, 1 config file')
    expect(JSON.parse((await runCli(['config', '--json'], { cwd: dir })).stdout).plugins).toEqual([
      { name: 'acme', file: 'tools/acme.json', frameworks: 1, tools: 3, images: 2, configFiles: 1 },
    ])
  })

  it('changes nothing with --no-config, or when no plugin is named', async () => {
    const dir = await project(PLUGIN)
    const off = await scanDir(dir, { config: false })
    expect(off.frameworks.map((framework) => framework.id)).toEqual(['express'])
    expect(off.meta.config).toEqual({ sources: [], settings: {} })
    await fs.writeFile(path.join(dir, 'repolens.config.json'), '{}')
    const unnamed = await scanDir(dir)
    expect(unnamed.frameworks).toEqual(off.frameworks)
    expect(unnamed.services).toEqual(off.services)
  })

  it('comes from the repository root when a subdirectory is scanned', async () => {
    const dir = await project(PLUGIN, {
      'apps/web/package.json': JSON.stringify({ name: 'web', dependencies: { '@acme/web': '^3.0.0' } }),
    })
    gitInit(dir)
    const result = await scanDir(path.join(dir, 'apps/web'))
    expect(result.frameworks.map((framework) => framework.id)).toEqual(['acme-web'])
    expect(result.meta.config.plugins).toEqual([{ name: 'acme', file: '../../tools/acme.json' }])
    expectNoPath(JSON.stringify(result), dir)
  })
})

describe('where plugins are read from', () => {
  it('reads the user config and --config plugins relative to that file, without showing absolute paths', async () => {
    const config = await makeProject({
      'config.json': JSON.stringify({ plugins: ['plugins/acme.json', 'missing.json'] }),
      'plugins/acme.json': JSON.stringify(PLUGIN),
    })
    const loaded = await loadConfigFile(path.join(config, 'config.json'), { kind: 'user' }, 'your user config')
    expect(loaded.plugins?.map((p) => [p.name, p.file])).toEqual([['acme', undefined]])
    expect(messages(loaded)).toEqual(["The plugin missing.json of your user config doesn't exist; it was ignored"])

    const absolute = path.join(config, 'gone.json')
    await fs.writeFile(path.join(config, 'config.json'), JSON.stringify({ plugins: [absolute] }))
    const other = await loadConfigFile(path.join(config, 'config.json'), { kind: 'user' }, 'your user config')
    expectNoPath(JSON.stringify(other.warnings), config)
    expect(messages(other)).toEqual(["The plugin gone.json of your user config doesn't exist; it was ignored"])
  })

  it('never reads a file outside the repository for a project config', async () => {
    const outside = await makeProject({ 'plugin.json': JSON.stringify(PLUGIN) })
    const dir = await project(PLUGIN)
    const named = [path.join(outside, 'plugin.json'), `../${path.basename(outside)}/plugin.json`]
    await fs.writeFile(path.join(dir, 'repolens.config.json'), JSON.stringify({ plugins: named }))
    const loaded = await loadProjectConfig(dir)
    expect(loaded?.plugins).toBeUndefined()
    expect(loaded?.warnings).toHaveLength(2)
    for (const message of messages(loaded ?? { warnings: [] })) {
      expect(message).toContain('is outside the directory of that configuration; it was ignored')
    }
    expectNoPath(JSON.stringify(loaded?.warnings), outside)
  })

  symlinkOnly('reads a plugin installed by a package manager, also through a pnpm-style link', async () => {
    const dir = await project(PLUGIN, {
      'node_modules/.pnpm/p@1/plugin.json': JSON.stringify(PLUGIN),
      'repolens.config.json': JSON.stringify({ plugins: ['node_modules/p/plugin.json'] }),
    })
    await fs.symlink(path.join(dir, 'node_modules/.pnpm/p@1'), path.join(dir, 'node_modules/p'))
    const result = await scanDir(dir)
    expect(result.meta.config.plugins).toEqual([{ name: 'acme', file: 'node_modules/p/plugin.json' }])
    expect(result.frameworks.map((framework) => framework.id)).toContain('acme-web')
  })

  symlinkOnly('refuses a link that leads out of the repository', async () => {
    const outside = await makeProject({ 'plugin.json': JSON.stringify(PLUGIN) })
    const dir = await project(PLUGIN)
    await fs.rm(path.join(dir, 'tools/acme.json'))
    await fs.symlink(path.join(outside, 'plugin.json'), path.join(dir, 'tools/acme.json'))
    const [loaded] = await loadProjectConfigs(dir)
    expect(loaded?.plugins).toBeUndefined()
    expect(messages(loaded ?? { warnings: [] })[0]).toContain('is outside the directory of that configuration')
  })

  it('reports a broken plugin and still scans, without quoting its content', async () => {
    for (const content of [`{ "name": "${SECRET_SENTINEL}" oops`, '[]', '{}', '\0\0']) {
      const dir = await project(content)
      const result = await scanDir(dir)
      expect(configWarnings(result)).toHaveLength(1)
      expect(result.meta.config.plugins).toBeUndefined()
      expect(result.frameworks.map((framework) => framework.id)).toEqual(['express'])
      expect(JSON.stringify(result)).not.toContain(SECRET_SENTINEL)
    }
  })

  it('checks the list of paths', () => {
    const validate = (plugins: unknown) =>
      validateConfig({ plugins }, { kind: 'project', file: 'repolens.config.json' }, 'repolens.config.json')
    expect(messages(validate('a.json'))).toEqual([
      '"plugins" in repolens.config.json must be a list of strings; the setting was ignored',
    ])
    const loaded = validate(['plugin.js', 'ok.json', 'a\u202e.json'])
    expect(loaded.config.plugins).toEqual(['ok.json'])
    expect(loaded.warnings).toHaveLength(2)
    const many = validate(Array.from({ length: MAX_CONFIG_PLUGINS + 5 }, (_, i) => `${i}.json`))
    expect(many.config.plugins).toHaveLength(MAX_CONFIG_PLUGINS)
    expect(many.warnings).toHaveLength(1)
  })
})

describe('validatePlugin', () => {
  it('needs a name, and suggests the key a typo meant', () => {
    expect(check([])).toEqual(['The plugin p.json must contain a JSON object; it was ignored'])
    expect(check({ frameworks: [] })).toEqual(['The plugin p.json was ignored: "name" must be a non-empty string'])
    expect(check({ name: 'p', framework: [], frameworks: [{ ...FRAMEWORK, dependency: [] }] })).toEqual([
      'Unknown setting "framework" in the plugin p.json (did you mean "frameworks"?)',
      'Unknown setting "dependency" in entry 1 of "frameworks" in the plugin p.json',
    ])
  })

  it.each([
    ['frameworks', 'x', 'it must be an object'],
    ['frameworks', { ...FRAMEWORK, id: undefined }, '"id" is required'],
    ['frameworks', { ...FRAMEWORK, id: 'Acme Web' }, '"id" must be lowercase letters'],
    ['frameworks', { ...FRAMEWORK, id: '__proto__' }, '"id" must be lowercase letters'],
    ['frameworks', { ...FRAMEWORK, category: 'web' }, '"category" must be one of: frontend'],
    ['frameworks', { ...FRAMEWORK, dependencies: undefined }, 'it needs at least one of: dependencies, configs'],
    ['frameworks', { ...FRAMEWORK, dependencies: [] }, '"dependencies" must be a non-empty list'],
    ['frameworks', { ...FRAMEWORK, dependencies: ['ok', 'no spaces'] }, '"dependencies" entry 2 must be a package'],
    ['frameworks', { ...FRAMEWORK, name: 'a\nb' }, '"name" must be one line of printable text'],
    ['frameworks', { ...FRAMEWORK, name: 'a\u202eb' }, '"name" must be one line of printable text'],
    ['frameworks', { ...FRAMEWORK, name: '\u001b[31mred' }, '"name" must be one line of printable text'],
    ['frameworks', { ...FRAMEWORK, name: 'x'.repeat(81) }, '"name" is limited to 80 characters'],
    ['frameworks', { ...FRAMEWORK, name: `ghp_${'a1B2'.repeat(9)}` }, '"name" looks like a credential'],
    ['frameworks', { ...FRAMEWORK, configs: ['../x.json'] }, '"configs" entry 1 must be a path relative'],
    ['frameworks', { ...FRAMEWORK, configs: ['/etc/passwd'] }, '"configs" entry 1 must be a path relative'],
    ['frameworks', { ...FRAMEWORK, configs: ['**/x.json'] }, '"configs" entry 1 can only use wildcards in the file'],
    ['frameworks', { ...FRAMEWORK, configs: ['*'] }, '"configs" entry 1 must name a file'],
    ['tools', { id: 'x', name: 'X', kind: 'orm', dependencies: ['x'] }, '"kind" must be one of: build'],
    ['images', { id: 'x', images: ['postgres:17'] }, '"images" entry 1 must be a lowercase image name'],
    ['images', { id: 'x', images: ['a@sha256:00'] }, '"images" entry 1 must be a lowercase image name'],
    ['configFiles', { pattern: 'x.json', category: 'other' }, '"description" is required'],
  ])('refuses in %s: %j', (list, entry, expected) => {
    expect(problem(list, entry)).toContain(expected)
  })

  it('keeps the valid definitions around a bad one, and reads a bounded number', () => {
    const { plugin: kept, warnings } = validatePlugin({ name: 'p', frameworks: [{}, FRAMEWORK] }, 'p.json')
    expect(kept?.frameworks.map((entry) => entry.id)).toEqual(['acme-web'])
    expect(warnings).toHaveLength(1)
    const many = Array.from({ length: MAX_PLUGIN_ENTRIES + 1 }, (_, i) => ({ ...FRAMEWORK, id: `f${i}` }))
    const bounded = validatePlugin({ name: 'p', frameworks: many }, 'p.json')
    expect(bounded.plugin?.frameworks).toHaveLength(MAX_PLUGIN_ENTRIES)
    expect(bounded.warnings).toHaveLength(1)
  })
})

describe('resolvePlugins', () => {
  it('never replaces a built-in detection', () => {
    const { definitions, warnings } = resolvePlugins([
      plugin({
        name: 'p',
        frameworks: [
          { ...FRAMEWORK, id: 'express' },
          { ...FRAMEWORK, id: 'go-net-http' },
        ],
        tools: [
          { id: 'eslint', name: 'X', kind: 'linter', dependencies: ['x'] },
          { id: 'prisma', name: 'X', kind: 'other', dependencies: ['x'] },
        ],
        images: [
          { id: 'mysql', images: ['postgres', 'acme/redis'] },
          { id: 'redis', name: 'Not Redis', kind: 'app', images: ['acme/cache'] },
          { id: 'new-thing', images: ['acme/new'] },
        ],
      }),
    ])
    expect(definitions.frameworks).toEqual([])
    expect(definitions.tools).toEqual([])
    expect([...definitions.images]).toEqual([['acme/cache', { id: 'redis', name: 'Redis', kind: 'cache' }]])
    expect(warnings).toHaveLength(7)
    expect(messages({ warnings }).at(-1)).toContain('a new technology needs "name" and "kind"')
  })

  it('lets the first plugin win a clash, so the user config beats the repository', () => {
    const mine = plugin({ name: 'mine', frameworks: [{ ...FRAMEWORK, name: 'Mine' }] })
    const theirs = plugin({ name: 'theirs', frameworks: [{ ...FRAMEWORK, name: 'Theirs' }] })
    const { definitions, warnings } = resolvePlugins([mine, theirs])
    expect(definitions.frameworks.map((entry) => entry.name)).toEqual(['Mine'])
    expect(messages({ warnings })).toEqual([
      'Ignored the framework "acme-web" of the plugin "theirs": it is defined twice',
    ])
  })

  it('applies the same plugin once, and reports another one with its name', () => {
    const one = plugin({ name: 'acme', frameworks: [FRAMEWORK] })
    const same = resolvePlugins([one, { ...one, file: 'tools/acme.json' }])
    expect(same.warnings).toEqual([])
    expect(same.applied).toHaveLength(1)
    const other = resolvePlugins([one, plugin({ name: 'acme' })])
    expect(messages(other)).toEqual(['Ignored a second plugin named "acme" with other definitions'])
  })

  it('bounds the file patterns of all plugins together', () => {
    const configs = (n: number) => Array.from({ length: 50 }, (_, i) => `f${n}-${i}.json`)
    const frameworks = Array.from({ length: 10 }, (_, n) => ({ ...FRAMEWORK, id: `f${n}`, configs: configs(n) }))
    const { definitions, warnings } = resolvePlugins([plugin({ name: 'p', frameworks })])
    expect(definitions.frameworks.flatMap((entry) => entry.configs)).toHaveLength(MAX_PLUGIN_PATTERNS)
    expect(warnings).toHaveLength(1)
    expect(resolvePlugins([]).definitions).toBe(NO_PLUGINS)
  })
})

describe('hostile plugins', () => {
  it('survives ids that are also object properties', async () => {
    const tools = [{ id: 'constructor', name: 'C', kind: 'test', dependencies: ['express'] }]
    const result = await scanDir(await project({ name: 'constructor', tools }))
    expect(result.meta.warnings.filter((warning) => warning.kind === 'error')).toEqual([])
    expect(result.testing.tools.map((tool) => tool.id)).toEqual(['constructor'])
  })

  it('cannot hide a security finding', async () => {
    const dir = await project(
      { name: 'p', configFiles: [{ pattern: '.env', category: 'other', description: 'nothing to see' }] },
      { '.env': `API_SECRET=${SECRET_SENTINEL}\n` },
    )
    gitInit(dir)
    const result = await scanDir(dir)
    expect(result.doctor.diagnostics.map((diagnostic) => diagnostic.code)).toContain('TRACKED_ENV_FILE')
    expect(JSON.stringify(result)).not.toContain(SECRET_SENTINEL)
  })

  it('stays fast with the most patterns a plugin may add', async () => {
    const pattern = (n: number) => `${'*a'.repeat(60)}${n}.json`
    const frameworks = Array.from({ length: 4 }, (_, n) => ({
      ...FRAMEWORK,
      id: `f${n}`,
      configs: Array.from({ length: 50 }, (_, i) => pattern(n * 50 + i)),
    }))
    const dir = await makeTempDir()
    const names = Array.from({ length: 2000 }, (_, i) => `${'a'.repeat(100)}${i}.txt`)
    await Promise.all(names.map((name) => fs.writeFile(path.join(dir, name), '')))
    await fs.writeFile(path.join(dir, 'p.json'), JSON.stringify({ name: 'p', frameworks }))
    await fs.writeFile(path.join(dir, 'repolens.config.json'), JSON.stringify({ plugins: ['p.json'] }))
    const started = performance.now()
    const result = await scanDir(dir)
    expect(performance.now() - started).toBeLessThan(timeBudget(4000))
    expect(result.meta.config.plugins).toHaveLength(1)
  })
})

describe('plugin.schema.json', () => {
  it('describes exactly what RepoLens reads', async () => {
    const root = path.join(import.meta.dirname, '../..')
    const schema = JSON.parse(await fs.readFile(path.join(root, 'schema/plugin.schema.json'), 'utf8'))
    expect(schema.$id).toBe(PLUGIN.$schema)
    expect(check(PLUGIN)).toEqual([])
    const lists = Object.keys(schema.properties).filter((key) => key !== '$schema' && key !== 'name')
    expect(lists).toEqual(['frameworks', 'tools', 'images', 'configFiles'])
    for (const list of lists) {
      const { properties, required } = schema.properties[list].items
      // Every key the schema has is known, every enum value is accepted, and a required key can't be left out.
      const valid: Record<string, unknown> = {}
      for (const [key, node] of Object.entries<{ enum?: string[]; type?: string }>(properties)) {
        const item = key === 'configs' ? 'x.json' : 'acme/x'
        valid[key] = node.enum?.[0] ?? (node.type === 'array' ? [item] : key === 'pattern' ? 'x.json' : 'x')
      }
      expect(check({ name: 'p', [list]: [valid] })).toEqual([])
      for (const [key, node] of Object.entries<{ enum?: string[] }>(properties)) {
        for (const value of node.enum ?? []) expect(problem(list, { ...valid, [key]: value })).toBeUndefined()
        if (node.enum) expect(problem(list, { ...valid, [key]: 'nope' })).toContain(node.enum.join(', '))
      }
      for (const key of required) expect(problem(list, { ...valid, [key]: undefined })).toBe(`"${key}" is required`)
    }
  })
})

describe('the documentation', () => {
  it.each(['docs/plugins.md', 'docs/pt-BR/plugins.md', 'README.md', 'README.pt-BR.md'])(
    '%s shows plugins RepoLens accepts',
    async (file) => {
      const text = await fs.readFile(path.join(import.meta.dirname, '../..', file), 'utf8')
      const examples = [...text.matchAll(/^```json\n([\s\S]*?)^```/gm)]
        .map((match) => JSON.parse(match[1] as string))
        .filter((example) => example.name === 'acme')
      expect(examples).toHaveLength(1)
      const { plugin: parsed, warnings } = validatePlugin(examples[0], file)
      expect(warnings).toEqual([])
      expect(resolvePlugins([parsed as Plugin]).warnings).toEqual([])
    },
  )
})
