/**
 * How the packages and services of a repository fit together, derived from a
 * scan result alone. Every edge follows from something the repository
 * declares (a manifest, a published port, a build context, `depends_on`);
 * nothing is guessed from names, and a link that could mean two things is left
 * out: a missing arrow is better than a wrong one.
 */
import semver from 'semver'
import { compareDirectories, serviceProject } from '../facts/compose.ts'
import type {
  DatabaseNode,
  DependencyEntry,
  DependencyKind,
  GraphEdge,
  GraphNode,
  PackageNode,
  ProjectGraph,
  ScanResult,
  Service,
  ServiceNode,
} from '../types.ts'
import { SCHEMA_VERSION } from '../types.ts'
import { compareText } from '../utils/compare.ts'
import { dirOf, joinPath, normalizeRelative } from '../utils/paths.ts'
import { cleanUntrusted } from '../utils/text.ts'
import { buildContext, frameworksIn, publishedHostPorts, serviceDockerfile } from './shared/facts.ts'
import { safeText } from './shared/text.ts'

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

interface PackageInfo {
  name: string
  path: string
  ecosystem: 'node' | 'go'
  version?: string
  workspace: boolean
}

/** Every package the scan knows by name: workspace members first, then the others that declare dependencies. */
function knownPackages(result: ScanResult): PackageInfo[] {
  const packages: PackageInfo[] = (result.workspace?.packages ?? []).map((pkg) => ({ ...pkg, workspace: true }))
  const listed = new Set(packages.map((pkg) => `${pkg.ecosystem}\0${pkg.path}`))
  for (const { name, path, ecosystem } of result.dependencies.packages) {
    if (!listed.has(`${ecosystem}\0${path}`)) packages.push({ name, path, ecosystem, workspace: false })
  }
  return packages
}

const PATH_PROTOCOL = /^(?:file|link|portal):/

/**
 * Whether an npm-style range resolves to the repository's own copy of a
 * workspace package: package managers link it when its version satisfies the
 * range and fetch the published one otherwise.
 */
export function linksToWorkspace(range: string, version: string | undefined): boolean {
  const value = range.trim()
  if (value.startsWith('workspace:') || value.startsWith('catalog:')) return true
  // npm: aliases, Git and tarball URLs, and GitHub shorthands name another source.
  if (/[:/]/.test(value)) return false
  if (value === '' || semver.validRange(value) === null) return true
  return version === undefined || semver.valid(version) === null
    ? true
    : semver.satisfies(version, value, { includePrerelease: true })
}

/** The package of this repository a dependency refers to, if it is one. */
function localTarget(
  from: PackageInfo,
  dependency: DependencyEntry,
  byName: ReadonlyMap<string, PackageInfo[]>,
  byPath: ReadonlyMap<string, PackageInfo>,
): PackageInfo | undefined {
  if (from.ecosystem === 'node' && PATH_PROTOCOL.test(dependency.version)) {
    const path = normalizeRelative(joinPath(from.path, dependency.version.replace(PATH_PROTOCOL, '')))
    return path === null ? undefined : byPath.get(path)
  }
  // `"ui": "workspace:@acme/ui@*"` depends on @acme/ui under another name.
  const alias = /^workspace:((?:@[^/@]+\/)?[^/@]+)@/.exec(dependency.version)?.[1]
  const found = byName.get(`${from.ecosystem}\0${alias ?? dependency.name}`) ?? []
  const [target] = found
  if (!target || found.length > 1) return undefined
  if (from.ecosystem === 'go') return target
  // Only workspace members (and the root) are linked by name; anything else comes from the registry.
  if (!target.workspace || !(from.workspace || from.path === '.')) return undefined
  return linksToWorkspace(dependency.version, target.version) ? target : undefined
}

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------

/** A service as developers think of it: one per Compose directory and name, whatever the file variants. */
interface ServiceGroup {
  id: string
  dir: string
  services: Service[]
}

function projectDir(service: Service): string {
  return dirOf(service.includedFrom ?? service.source)
}

/** compose.yaml and compose.prod.yaml describe the same `db` twice; the graph shows it once. */
function groupServices(services: readonly Service[]): ServiceGroup[] {
  const groups = new Map<string, ServiceGroup>()
  for (const service of services) {
    const dir = projectDir(service)
    const key = `${dir}\0${service.name}`
    const group = groups.get(key)
    if (group) group.services.push(service)
    else
      groups.set(key, {
        id: `service:${service.includedFrom ?? service.source}:${service.name}`,
        dir,
        services: [service],
      })
  }
  return [...groups.values()]
}

/** Databases that speak another one's protocol, so its driver connects to them. */
const COMPATIBLE: Readonly<Record<string, readonly string[]>> = {
  postgresql: ['cockroachdb'],
  mysql: ['mariadb'],
  mariadb: ['mysql'],
  redis: ['valkey', 'keydb', 'dragonfly'],
  cassandra: ['scylladb'],
}

function groupsRunning(groups: readonly ServiceGroup[], database: string): ServiceGroup[] {
  const running = (id: string) => groups.filter((group) => group.services.some((s) => s.technology?.id === id))
  const exact = running(database)
  return exact.length > 0 ? exact : (COMPATIBLE[database] ?? []).flatMap(running)
}

// ---------------------------------------------------------------------------
// Graph
// ---------------------------------------------------------------------------

const KIND_RANK: Record<DependencyKind, number> = { prod: 0, optional: 1, peer: 2, dev: 3, indirect: 4 }

class EdgeSet {
  readonly #edges = new Map<string, GraphEdge>()
  readonly #variables = new Map<string, Set<string>>()

  add(edge: GraphEdge): void {
    if (edge.from === edge.to) return
    const key = `${edge.kind}\0${edge.from}\0${edge.to}`
    if (edge.variables) {
      const names = this.#variables.get(key) ?? new Set<string>()
      for (const name of edge.variables) names.add(name)
      this.#variables.set(key, names)
    }
    const existing = this.#edges.get(key)
    if (!existing) {
      this.#edges.set(key, edge)
      return
    }
    // The same package as a peer and a dev dependency is one edge, of the stronger kind.
    if (edge.dependency && existing.dependency && KIND_RANK[edge.dependency] < KIND_RANK[existing.dependency]) {
      existing.dependency = edge.dependency
    }
  }

  get all(): GraphEdge[] {
    return [...this.#edges].map(([key, edge]) => {
      const names = this.#variables.get(key)
      return names ? { ...edge, variables: [...names].sort(compareText) } : edge
    })
  }
}

function clean(value: string): string {
  return cleanUntrusted(value, { oneLine: true })
}

const EDGE_ORDER: Record<GraphEdge['kind'], number> = { 'depends-on': 0, uses: 1, 'built-from': 2, 'starts-after': 3 }

/** Build the graph from a scan result. Pass one filtered by confidence to leave uncertain findings out. */
export function buildGraph(result: ScanResult): ProjectGraph {
  const known = knownPackages(result)
  const byName = new Map<string, PackageInfo[]>()
  const byPath = new Map<string, PackageInfo>()
  for (const pkg of known) {
    const key = `${pkg.ecosystem}\0${pkg.name}`
    const sameName = byName.get(key)
    if (sameName) sameName.push(pkg)
    else byName.set(key, [pkg])
    if (!byPath.has(pkg.path)) byPath.set(pkg.path, pkg)
  }
  const packageId = (path: string) => `package:${path}`
  const edges = new EdgeSet()

  const infoAt = new Map(known.map((pkg) => [`${pkg.ecosystem}\0${pkg.path}`, pkg]))
  for (const { path, ecosystem, dependencies } of result.dependencies.packages) {
    const from = infoAt.get(`${ecosystem}\0${path}`)
    if (!from) continue
    for (const dependency of dependencies) {
      if (dependency.kind === 'indirect') continue
      const target = localTarget(from, dependency, byName, byPath)
      if (!target) continue
      edges.add({
        from: packageId(path),
        to: packageId(target.path),
        kind: 'depends-on',
        dependency: dependency.kind,
      })
    }
  }

  const groups = groupServices(result.services.services)
  const { dockerfiles } = result.services
  // Packages that hold code even without a dependency: a Go module with a framework, a package with routes.
  const withCode = new Set([
    ...result.frameworks.flatMap((framework) => framework.packages),
    ...result.routes.routes.flatMap((route) => (route.package === undefined ? [] : [route.package])),
  ])
  const packagePaths = new Set([...byPath.keys(), ...withCode])
  /** Deepest package that contains the file, or "." for the root. */
  const ownerOf = (file: string): string => {
    for (let dir = dirOf(file); dir !== '.'; dir = dirOf(dir)) if (packagePaths.has(dir)) return dir
    return '.'
  }

  const serving = new Map<number, Set<string>>()
  const exposing = new Map<number, Set<string>>()
  const addTo = (map: Map<number, Set<string>>, port: number, id: string) => {
    const ids = map.get(port)
    if (ids) ids.add(id)
    else map.set(port, new Set([id]))
  }
  for (const group of groups) {
    for (const port of group.services.flatMap(publishedHostPorts)) addTo(serving, port, group.id)
  }
  for (const dockerfile of dockerfiles) {
    const owner = ownerOf(dockerfile.path)
    // The root's Dockerfile can build anything in a monorepo; it says nothing about one package.
    if (owner === '.') continue
    for (const exposed of dockerfile.exposes) addTo(exposing, Number.parseInt(exposed, 10), packageId(owner))
  }

  /** Services each package reaches through a variable. */
  const reached = new Map<string, Set<string>>()
  for (const variable of result.environment.variables) {
    const ports = new Set(
      // A remote endpoint can share a port number with a local service without being related to it.
      variable.endpoints.flatMap((endpoint) => (endpoint.local && endpoint.port !== null ? [endpoint.port] : [])),
    )
    for (const port of ports) {
      const targets = serving.get(port) ?? exposing.get(port) ?? new Set<string>()
      const [target] = targets
      if (target === undefined || targets.size > 1) continue
      for (const path of variable.packages ?? []) {
        edges.add({ from: packageId(path), to: target, kind: 'uses', variables: [variable.name] })
        reached.set(path, (reached.get(path) ?? new Set<string>()).add(target))
      }
    }
  }

  const databaseNodes: DatabaseNode[] = []
  for (const database of result.databases.databases) {
    const running = groupsRunning(groups, database.id)
    const id = `database:${database.id}`
    const runningIds = new Set(running.map((group) => group.id))
    let external = false
    for (const path of database.packages ?? []) {
      const from = packageId(path)
      // A variable's port already says which of the services it is.
      if ([...(reached.get(path) ?? [])].some((target) => runningIds.has(target))) continue
      const [only] = running
      if (only && running.length === 1) {
        edges.add({ from, to: only.id, kind: 'uses' })
        continue
      }
      external = true
      edges.add({ from, to: id, kind: 'uses' })
    }
    if (external) databaseNodes.push({ id, kind: 'database', name: database.name })
  }

  // A variant file (compose.prod.yaml) can depend on a service of the base file it is combined with.
  const byProject = new Map<string, ServiceGroup>()
  for (const group of groups) {
    for (const service of group.services) {
      byProject.set(`${serviceProject(service)}\0${service.name}`, group)
      byProject.set(`${group.dir}\0${service.name}`, group)
    }
  }
  for (const group of groups) {
    for (const service of group.services) {
      const context = buildContext(service)
      if (context !== null) {
        // In a monorepo the context is often the root and the Dockerfile says which package it is.
        const dockerfile = serviceDockerfile(service, dockerfiles)?.path
        const owner = dockerfile === undefined ? '.' : ownerOf(dockerfile)
        const source = owner !== '.' ? owner : context
        if (source === '.' || packagePaths.has(source)) {
          edges.add({ from: group.id, to: packageId(source), kind: 'built-from' })
        }
      }
      for (const name of service.dependsOn) {
        const target = byProject.get(`${serviceProject(service)}\0${name}`) ?? byProject.get(`${group.dir}\0${name}`)
        if (target) edges.add({ from: group.id, to: target.id, kind: 'starts-after' })
      }
    }
  }

  // Workspace members always show; other packages when they hold recognized code or take part in an edge.
  const members = new Set((result.workspace?.packages ?? []).map((pkg) => pkg.path))
  const shown = new Set([...members, ...[...withCode].filter((path) => path !== '.' || members.size === 0)])
  for (const { from, to } of edges.all) {
    for (const id of [from, to]) if (id.startsWith('package:')) shown.add(id.slice('package:'.length))
  }
  if (shown.size === 0) shown.add('.')

  const packageNodes = [...shown].sort(compareDirectories).map((path): PackageNode => {
    const name = byPath.get(path)?.name ?? (path === '.' ? result.project.name : path)
    return {
      id: packageId(path),
      kind: 'package',
      name: clean(name),
      path,
      workspace: members.has(path),
      frameworks: frameworksIn(path, result.frameworks).map(clean),
    }
  })
  const serviceNodes = groups.map((group): ServiceNode => {
    const [service] = group.services as [Service]
    const recognized = group.services.find((candidate) => candidate.technology) ?? service
    return {
      id: group.id,
      kind: 'service',
      name: clean(service.name),
      project: group.dir,
      source: service.source,
      serviceKind: recognized.kind,
      ...(recognized.technology ? { technology: recognized.technology } : {}),
      ...(recognized.image !== undefined ? { image: safeText(recognized.image) } : {}),
    }
  })
  databaseNodes.sort((a, b) => compareText(a.id, b.id))
  serviceNodes.sort(
    (a, b) => compareDirectories(a.project, b.project) || compareText(a.name, b.name) || compareText(a.id, b.id),
  )

  const nodes: GraphNode[] = [...packageNodes, ...serviceNodes, ...databaseNodes]
  const position = new Map(nodes.map((node, index) => [node.id, index]))
  const at = (id: string) => position.get(id) ?? -1
  const sorted = edges.all.sort(
    (a, b) => at(a.from) - at(b.from) || at(a.to) - at(b.to) || EDGE_ORDER[a.kind] - EDGE_ORDER[b.kind],
  )
  return { schemaVersion: SCHEMA_VERSION, nodes, edges: sorted }
}

/** Graph as pretty-printed JSON, for `repolens graph --json`. */
export function renderGraphJson(graph: ProjectGraph): string {
  return `${JSON.stringify(graph, null, 2)}\n`
}
