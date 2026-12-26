import { describe, expect, it } from 'vitest'
import { filterByConfidence } from '../../src/core/confidence.ts'
import { buildGraph, linksToWorkspace } from '../../src/output/graph.ts'
import type { GraphEdge, PackageDependencies, ScanResult, Service, WorkspacePackage } from '../../src/types.ts'
import { makeResult, sampleScanResult } from '../factories.ts'
import { expectNoPath, makeProject, SECRET_SENTINEL, scanDir, scanFixture, timeBudget } from '../helpers.ts'

/** "package:apps/web -depends-on dev-> package:packages/ui" */
function arrows(result: ScanResult): string[] {
  const detail = (edge: GraphEdge) => edge.dependency ?? edge.variables?.join('+')
  return buildGraph(result).edges.map((edge) =>
    [`${edge.from} -${edge.kind}`, detail(edge)].filter(Boolean).join(' ').concat(`-> ${edge.to}`),
  )
}

function ids(result: ScanResult): string[] {
  return buildGraph(result).nodes.map((node) => node.id)
}

function member(name: string, path: string, version?: string): WorkspacePackage {
  return { name, path, ecosystem: 'node', ...(version ? { version } : {}) }
}

function declares(
  name: string,
  path: string,
  dependencies: Record<string, string>,
  kind: PackageDependencies['dependencies'][number]['kind'] = 'prod',
): PackageDependencies {
  const entries = Object.entries(dependencies).map(([dep, version]) => ({ name: dep, version, kind }))
  return { name, path, ecosystem: 'node', dependencies: entries }
}

function workspace(packages: WorkspacePackage[], dependencies: PackageDependencies[]): Partial<ScanResult> {
  return { workspace: { tools: [], patterns: [], packages }, dependencies: { packages: dependencies, total: 0 } }
}

function service(name: string, overrides: Partial<Service> = {}): Service {
  return {
    name,
    source: 'compose.yaml',
    kind: 'other',
    ports: [],
    expose: [],
    dependsOn: [],
    volumes: [],
    environment: [],
    envFiles: [],
    profiles: [],
    healthcheck: false,
    ...overrides,
  }
}

function postgres(name: string, port: number, overrides: Partial<Service> = {}): Service {
  return service(name, {
    kind: 'database',
    technology: { id: 'postgresql', name: 'PostgreSQL' },
    ports: [{ host: port, container: 5432, protocol: 'tcp', raw: `${port}:5432` }],
    ...overrides,
  })
}

function services(...list: Service[]): Pick<ScanResult, 'services'> {
  return { services: { composeFiles: ['compose.yaml'], services: list, dockerfiles: [] } }
}

function usesPostgres(...packages: string[]): Pick<ScanResult, 'databases'> {
  return {
    databases: {
      orms: [],
      databases: [
        {
          id: 'postgresql',
          name: 'PostgreSQL',
          kind: 'relational',
          sources: ['dependency'],
          packages,
          confidence: 'high',
          evidence: [],
        },
      ],
    },
  }
}

/** The sample's DATABASE_URL, pointing at another port. */
function databaseUrl(port: number, packages: string[], local = true): Pick<ScanResult, 'environment'> {
  const base = sampleScanResult().environment
  const variable = base.variables.find(({ name }) => name === 'DATABASE_URL')
  if (!variable) throw new Error('the sample has DATABASE_URL')
  const endpoints = [{ file: '.env.example', scheme: 'postgres', port, local }]
  return { environment: { ...base, variables: [{ ...variable, packages, endpoints }] } }
}

describe('linksToWorkspace', () => {
  it.each([
    ['workspace:*', '1.0.0', true],
    ['catalog:', '1.0.0', true],
    ['*', '1.0.0', true],
    ['', '1.0.0', true],
    ['latest', '1.0.0', true],
    ['^1.0.0', '1.2.0', true],
    ['^1.0.0', undefined, true],
    ['^1.0.0', '2.0.0', false],
    ['npm:other@^1.0.0', '1.0.0', false],
    ['github:acme/ui', '1.0.0', false],
    ['acme/ui', '1.0.0', false],
    ['https://example.com/ui.tgz', '1.0.0', false],
  ])('%s with local version %s: %s', (range, version, expected) => {
    expect(linksToWorkspace(range, version)).toBe(expected)
  })
})

describe('buildGraph: packages', () => {
  it('links workspace packages, but not a version the registry provides', () => {
    const result = makeResult(
      workspace(
        [member('web', 'apps/web'), member('ui', 'packages/ui', '2.0.0'), member('core', 'packages/core', '1.0.0')],
        [declares('web', 'apps/web', { ui: '^1.0.0', core: '^1.0.0', vue: '^3.0.0' })],
      ),
    )
    expect(arrows(result)).toEqual(['package:apps/web -depends-on prod-> package:packages/core'])
    expect(ids(result)).toEqual(['package:apps/web', 'package:packages/core', 'package:packages/ui'])
  })

  it('follows workspace aliases and file: paths', () => {
    const result = makeResult(
      workspace(
        [member('web', 'apps/web'), member('@acme/ui', 'packages/ui'), member('core', 'packages/core')],
        [
          declares('web', 'apps/web', {
            design: 'workspace:@acme/ui@*',
            anything: 'file:../../packages/core',
            outside: 'file:../../../secret',
          }),
        ],
      ),
    )
    expect(arrows(result)).toEqual([
      'package:apps/web -depends-on prod-> package:packages/core',
      'package:apps/web -depends-on prod-> package:packages/ui',
    ])
  })

  it('keeps one arrow of the strongest kind, and none to itself', () => {
    const packages = [member('ui', 'packages/ui'), member('config', 'packages/config')]
    const dev = declares('ui', 'packages/ui', { config: 'workspace:*', ui: 'workspace:*' }, 'dev')
    dev.dependencies.push({ name: 'config', version: 'workspace:*', kind: 'peer' })
    expect(arrows(makeResult(workspace(packages, [dev])))).toEqual([
      'package:packages/ui -depends-on peer-> package:packages/config',
    ])
  })

  it('leaves out a name two packages share, and the root unless it takes part', () => {
    const packages = [member('ui', 'a/ui'), member('ui', 'b/ui'), member('web', 'web')]
    const ambiguous = makeResult(workspace(packages, [declares('web', 'web', { ui: '*' })]))
    expect(arrows(ambiguous)).toEqual([])
    expect(ids(ambiguous)).not.toContain('package:.')
    const root = makeResult(workspace(packages, [declares('root', '.', { web: 'workspace:*' }, 'dev')]))
    expect(arrows(root)).toEqual(['package:. -depends-on dev-> package:web'])
    expect(ids(root)[0]).toBe('package:.')
  })

  it('links Go modules by path and ignores indirect requirements', () => {
    const go = (name: string, path: string, kind: 'prod' | 'indirect'): PackageDependencies => ({
      name,
      path,
      ecosystem: 'go',
      dependencies: [{ name: 'acme.dev/lib', version: 'v0.0.0', kind }],
    })
    const result = makeResult({
      workspace: {
        tools: [],
        patterns: [],
        packages: [{ name: 'acme.dev/lib', path: 'lib', ecosystem: 'go' }],
      },
      dependencies: { total: 1, packages: [go('acme.dev/api', 'api', 'prod'), go('acme.dev/job', 'job', 'indirect')] },
    })
    expect(arrows(result)).toEqual(['package:api -depends-on prod-> package:lib'])
  })

  it('shows the project itself when there is nothing else', () => {
    const graph = buildGraph(makeResult())
    expect(graph).toEqual({
      schemaVersion: 1,
      nodes: [{ id: 'package:.', kind: 'package', name: 'project', path: '.', workspace: false, frameworks: [] }],
      edges: [],
    })
  })
})

describe('buildGraph: services and databases', () => {
  it('connects the sample monorepo from ports, databases and dependencies', () => {
    expect(arrows(filterByConfidence(sampleScanResult()))).toEqual([
      'package:apps/api -uses DATABASE_URL-> service:docker-compose.yml:postgres',
      'package:apps/api -uses REDIS_URL-> service:docker-compose.yml:redis',
      'package:apps/web -uses API_URL-> package:apps/api',
    ])
  })

  it('uses the port to tell two services of the same database apart', () => {
    const both = services(postgres('main', 5432), postgres('reports', 5433))
    const known = makeResult({ ...both, ...usesPostgres('.'), ...databaseUrl(5433, ['.']) })
    expect(arrows(known)).toEqual(['package:. -uses DATABASE_URL-> service:compose.yaml:reports'])
    // Without a port nothing says which one it is: the database is shown on its own.
    expect(arrows(makeResult({ ...both, ...usesPostgres('.') }))).toEqual(['package:. -uses-> database:postgresql'])
  })

  it('ignores a remote endpoint that shares a port, and a port two services publish', () => {
    const remote = makeResult({
      ...services(service('proxy', postgres('x', 5432))),
      ...databaseUrl(5432, ['.'], false),
    })
    expect(arrows(remote)).toEqual([])
    const clash = makeResult({ ...services(postgres('a', 5432), postgres('b', 5432)), ...databaseUrl(5432, ['.']) })
    expect(arrows(clash)).toEqual([])
  })

  it('connects a driver to a service that speaks the same protocol', () => {
    const maria = service('db', { kind: 'database', technology: { id: 'mariadb', name: 'MariaDB' } })
    const base = usesPostgres('.').databases
    const mysql = base.databases.map((database) => ({ ...database, id: 'mysql', name: 'MySQL' }))
    const result = makeResult({ ...services(maria), databases: { ...base, databases: mysql } })
    expect(arrows(result)).toEqual(['package:. -uses-> service:compose.yaml:db'])
  })

  it('shows a service of several Compose files in one directory once', () => {
    const result = makeResult({
      ...services(
        service('app', { source: 'compose.prod.yaml', dependsOn: ['db'] }),
        postgres('db', 5432),
        postgres('db', 5432, { source: 'compose.prod.yaml' }),
        postgres('db', 5432, { source: 'other/compose.yaml' }),
      ),
    })
    expect(ids(result).filter((id) => id.startsWith('service:'))).toEqual([
      'service:compose.prod.yaml:app',
      'service:compose.yaml:db',
      'service:other/compose.yaml:db',
    ])
    expect(arrows(result)).toEqual(['service:compose.prod.yaml:app -starts-after-> service:compose.yaml:db'])
  })

  it('keeps a file two projects include apart, with an id for each', () => {
    const shared = { source: 'shared/compose.yaml' }
    const result = makeResult(
      services(
        postgres('db', 5432, { ...shared, includedFrom: 'a/compose.yaml' }),
        postgres('db', 5433, { ...shared, includedFrom: 'b/compose.yaml' }),
      ),
    )
    expect(ids(result).slice(1)).toEqual(['service:a/compose.yaml:db', 'service:b/compose.yaml:db'])
  })

  it('names every variable on one arrow, sorted, and stays fast with thousands of them', () => {
    const [variable] = databaseUrl(5432, ['.']).environment.variables
    if (!variable) throw new Error('has a variable')
    const variables = Array.from({ length: 10_000 }, (_, i) => ({ ...variable, name: `URL_${9_999 - i}` }))
    const result = makeResult({
      ...services(postgres('db', 5432)),
      environment: { files: [], usageTruncated: false, variables },
    })
    const started = performance.now()
    const [edge, ...rest] = buildGraph(result).edges
    expect(performance.now() - started).toBeLessThan(timeBudget(1000))
    expect(rest).toEqual([])
    expect(edge?.variables?.slice(0, 3)).toEqual(['URL_0', 'URL_1', 'URL_10'])
    expect(edge?.variables).toHaveLength(10_000)
  })

  it('finds the package a service is built from by its context or its Dockerfile', () => {
    const dockerfile = { baseImages: [], stages: 1, exposes: [], args: [] }
    const result = makeResult({
      ...workspace([member('api', 'apps/api'), member('web', 'apps/web')], []),
      services: {
        composeFiles: ['compose.yaml'],
        dockerfiles: [
          { ...dockerfile, path: 'apps/web/Dockerfile' },
          { ...dockerfile, path: 'docker/nginx/Dockerfile' },
        ],
        services: [
          service('api', { build: './apps/api' }),
          service('proxy', { build: './docker/nginx' }),
          service('remote', { build: 'https://github.com/acme/x.git' }),
          service('web', { build: '.', dockerfile: 'apps/web/Dockerfile' }),
        ],
      },
    })
    expect(arrows(result)).toEqual([
      'service:compose.yaml:api -built-from-> package:apps/api',
      'service:compose.yaml:web -built-from-> package:apps/web',
    ])
  })
})

describe('buildGraph: scanned projects', () => {
  it('connects every package that reads a variable, however many files another one has', async () => {
    const sources = Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [`apps/api/src/f${i}.ts`, 'connect(process.env.DATABASE_URL)\n']),
    )
    const dir = await makeProject({
      ...sources,
      'package.json': '{"name":"acme","private":true,"workspaces":["apps/*"]}',
      'apps/api/package.json': '{"name":"api"}',
      'apps/worker/package.json': '{"name":"worker"}',
      'apps/worker/main.ts': 'connect(process.env.DATABASE_URL)\n',
      '.env.example': `DATABASE_URL=postgres://u:${SECRET_SENTINEL}@localhost:5432/x\n`,
      'compose.yaml':
        'services:\n  db:\n    image: postgres:17\n    ports: ["5432:5432"]\n  app:\n    image: acme/app\n    environment:\n      DATABASE_URL: $DATABASE_URL\n',
    })
    expect(arrows(await scanDir(dir))).toEqual([
      'package:apps/api -uses DATABASE_URL-> service:compose.yaml:db',
      'package:apps/worker -uses DATABASE_URL-> service:compose.yaml:db',
    ])
  })

  it.each(['monorepo', 'docker-project', 'legacy-config', 'go-api', 'broken-env', 'plain-repo'])(
    '%s: every arrow joins two nodes, and nothing secret or absolute appears',
    async (fixture) => {
      const graph = buildGraph(await scanFixture(fixture))
      const known = new Set(graph.nodes.map((node) => node.id))
      expect(known.size).toBe(graph.nodes.length)
      for (const edge of graph.edges) expect([known.has(edge.from), known.has(edge.to)]).toEqual([true, true])
      const json = JSON.stringify(graph)
      expect(json).not.toContain(SECRET_SENTINEL)
      expectNoPath(json, process.cwd())
      expect(buildGraph(await scanFixture(fixture))).toEqual(graph)
    },
  )

  it('stays fast on thousands of packages and services', () => {
    const count = 4000
    const packages = Array.from({ length: count }, (_, i) => member(`p${i}`, `packages/p${i}`))
    const deps = packages.map((pkg, i) => declares(pkg.name, pkg.path, { [`p${(i + 1) % count}`]: '*' }))
    const list = packages.map((pkg, i) => postgres(`s${i}`, i + 1, { build: pkg.path, dependsOn: [`s${i - 1}`] }))
    const paths = packages.map((pkg) => pkg.path)
    const result = makeResult({ ...workspace(packages, deps), ...services(...list), ...usesPostgres(...paths) })
    const started = performance.now()
    expect(buildGraph(result).edges.length).toBeGreaterThan(count * 3)
    expect(performance.now() - started).toBeLessThan(timeBudget(1500))
  })
})
