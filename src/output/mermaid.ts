/**
 * Mermaid flowchart of a project graph. GitHub, GitLab, VS Code and most
 * documentation tools render it.
 *
 * Names come from the scanned repository, so a label only keeps characters
 * that mean nothing to Mermaid, Markdown or HTML; every other one becomes a
 * Mermaid entity (`#34;`). That also keeps a name from closing a code fence or
 * smuggling in a `%%{init}%%` directive.
 */
import type { GraphEdge, GraphNode, ProjectGraph, ServiceKind, ServiceNode } from '../types.ts'
import { cleanUntrusted } from '../utils/text.ts'
import { safeText, truncate } from './shared/text.ts'

/** Mermaid refuses larger diagrams unless the page raises its `maxEdges` and `maxTextSize`. */
export const MERMAID_MAX_EDGES = 500
export const MERMAID_MAX_TEXT = 50_000

const LABEL_LIMIT = 80
/** Variables named on an arrow before "+2". */
const VARIABLE_LIMIT = 2
const FRAMEWORK_LIMIT = 3

/** Escape repository text for a quoted Mermaid label. */
export function mermaidText(value: string): string {
  const line = truncate(safeText(cleanUntrusted(value, { oneLine: true })), LABEL_LIMIT)
  return line.replace(/[^\p{L}\p{N} _\-./@:+,…]/gu, (char) => `#${char.codePointAt(0)};`)
}

/** Readable, stable node ids: a package added elsewhere doesn't rename the others in a diff. */
function nodeIds(nodes: readonly GraphNode[]): Map<string, string> {
  const ids = new Map<string, string>()
  const taken = new Set<string>()
  for (const node of nodes) {
    const label = node.kind === 'package' ? (node.path === '.' ? 'root' : node.path) : node.name
    // The prefix keeps reserved words ("end", "graph") from being an id of their own.
    const base = `${node.kind}_${label.replace(/[^A-Za-z0-9]+/g, '_')}`
    let id = base
    for (let n = 2; taken.has(id); n++) id = `${base}_${n}`
    taken.add(id)
    ids.set(node.id, id)
  }
  return ids
}

const CYLINDERS: ReadonlySet<ServiceKind> = new Set(['database', 'cache', 'storage', 'search'])

function serviceDetail(service: ServiceNode): string | undefined {
  const detail = service.technology?.name ?? service.image
  return detail?.toLowerCase() === service.name.toLowerCase() ? undefined : detail
}

function nodeLine(node: GraphNode, id: string): string {
  const label = (name: string, detail?: string) =>
    `"${mermaidText(name)}${detail ? `<br/>${mermaidText(detail)}` : ''}"`
  if (node.kind === 'package') {
    return `${id}[${label(node.name, node.frameworks.slice(0, FRAMEWORK_LIMIT).join(', '))}]`
  }
  if (node.kind === 'database') return `${id}[(${label(node.name)})]`
  const text = label(node.name, serviceDetail(node))
  return CYLINDERS.has(node.serviceKind) ? `${id}[(${text})]` : `${id}([${text}])`
}

function edgeLabel(edge: GraphEdge): string {
  switch (edge.kind) {
    case 'depends-on':
      return edge.dependency === undefined || edge.dependency === 'prod' ? '' : edge.dependency
    case 'uses': {
      const variables = edge.variables ?? []
      const hidden = variables.length - VARIABLE_LIMIT
      return variables.slice(0, VARIABLE_LIMIT).join(', ') + (hidden > 0 ? ` +${hidden}` : '')
    }
    case 'built-from':
      return 'built from'
    case 'starts-after':
      return 'starts after'
  }
}

/** Solid arrows for what runs in production; dashed for development, builds and start order. */
function edgeLine(edge: GraphEdge, from: string, to: string): string {
  const label = edgeLabel(edge)
  const solid = edge.kind === 'uses' || (edge.kind === 'depends-on' && label === '')
  const arrow = solid ? '-->' : '-.->'
  return `${from} ${arrow}${label ? `|"${mermaidText(label)}"|` : ''} ${to}`
}

/** The graph as Mermaid source, without a code fence. */
export function renderMermaid(graph: ProjectGraph): string {
  const ids = nodeIds(graph.nodes)
  const id = (node: string) => ids.get(node) ?? node
  const lines = ['flowchart LR']
  const subgraph = (name: string, title: string, nodes: readonly GraphNode[]) => {
    if (nodes.length === 0) return
    lines.push(`  subgraph ${name}["${mermaidText(title)}"]`)
    for (const node of nodes) lines.push(`    ${nodeLine(node, id(node.id))}`)
    lines.push('  end')
  }

  const members = graph.nodes.filter((node) => node.kind === 'package' && node.workspace)
  subgraph('workspace', 'Workspace packages', members)
  for (const node of graph.nodes) {
    if (node.kind === 'package' && !node.workspace) lines.push(`  ${nodeLine(node, id(node.id))}`)
  }
  const services = graph.nodes.filter((node) => node.kind === 'service')
  const projects = [...new Set(services.map((service) => service.project))]
  projects.forEach((project, index) => {
    subgraph(
      index === 0 ? 'compose' : `compose_${index + 1}`,
      project === '.' ? 'Docker Compose' : `Docker Compose: ${project}`,
      services.filter((service) => service.project === project),
    )
  })
  for (const node of graph.nodes) if (node.kind === 'database') lines.push(`  ${nodeLine(node, id(node.id))}`)
  for (const edge of graph.edges) lines.push(`  ${edgeLine(edge, id(edge.from), id(edge.to))}`)
  return `${lines.join('\n')}\n`
}

/** The graph in a fenced block that Markdown renderers draw. */
export function renderMermaidBlock(graph: ProjectGraph): string {
  return `\`\`\`mermaid\n${renderMermaid(graph)}\`\`\`\n`
}
