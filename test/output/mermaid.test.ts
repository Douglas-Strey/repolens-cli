import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildGraph } from '../../src/output/graph.ts'
import { renderMarkdown } from '../../src/output/markdown.ts'
import { mermaidText, renderMermaid, renderMermaidBlock } from '../../src/output/mermaid.ts'
import type { GraphNode, PackageNode, ProjectGraph } from '../../src/types.ts'
import { sampleScanResult } from '../factories.ts'
import { scanFixture } from '../helpers.ts'

function pkg(name: string, path: string): PackageNode {
  return { id: `package:${path}`, kind: 'package', name, path, workspace: true, frameworks: [] }
}

function graph(nodes: GraphNode[], edges: ProjectGraph['edges'] = []): ProjectGraph {
  return { schemaVersion: 1, nodes, edges }
}

describe('mermaidText', () => {
  it('keeps package names readable and escapes everything Mermaid, Markdown or HTML could read', () => {
    expect(mermaidText('@acme/web-app_2.0')).toBe('@acme/web-app_2.0')
    expect(mermaidText('café 日本')).toBe('café 日本')
    expect(mermaidText('a"]; click b')).toBe('a#34;#93;#59; click b')
    expect(mermaidText('<img onerror=x>')).toBe('#60;img onerror#61;x#62;')
    expect(mermaidText('%%{init: {}}%%')).not.toMatch(/[%{}]/)
    expect(mermaidText('```\n# x')).toBe('#96;#96;#96; #35; x')
    expect(mermaidText('#quot;')).toBe('#35;quot#59;')
    expect(mermaidText('a\u202eb\u200bc')).toBe('abc')
    expect(mermaidText('x'.repeat(500)).length).toBeLessThan(100)
  })
})

describe('renderMermaid', () => {
  it('draws the monorepo fixture', async () => {
    expect(renderMermaid(buildGraph(await scanFixture('monorepo')))).toBe(`flowchart LR
  subgraph workspace["Workspace packages"]
    package_apps_api["@acme/api<br/>Fastify"]
    package_apps_web["@acme/web<br/>Nuxt, Vue"]
    package_packages_shared["@acme/shared"]
    package_packages_ui["@acme/ui<br/>Vue"]
  end
  package_services_billing["github.com/acme/billing<br/>net/http"]
  subgraph compose["Docker Compose"]
    service_minio[("minio")]
    service_postgres[("postgres<br/>PostgreSQL")]
    service_redis[("redis")]
  end
  package_apps_api --> package_packages_shared
  package_apps_api -->|"DATABASE_URL"| service_postgres
  package_apps_api -->|"REDIS_URL"| service_redis
  package_apps_web --> package_packages_ui
`)
  })

  it('gives every node its own id, and none a reserved word', () => {
    const out = renderMermaid(graph([pkg('a', 'a/b'), pkg('b', 'a-b'), pkg('c', 'a_b'), pkg('d', 'end')]))
    const ids = [...out.matchAll(/^ {4}(\w+)\[/gm)].map((match) => match[1])
    expect(ids).toEqual(['package_a_b', 'package_a_b_2', 'package_a_b_3', 'package_end'])
  })

  it('labels development dependencies, builds, start order and long variable lists', () => {
    const nodes = [pkg('a', 'a'), pkg('b', 'b')]
    const edge = { from: 'package:a', to: 'package:b' }
    const line = (rest: Partial<ProjectGraph['edges'][number]> & Pick<ProjectGraph['edges'][number], 'kind'>) =>
      renderMermaid(graph(nodes, [{ ...edge, ...rest }]))
        .trimEnd()
        .split('\n')
        .at(-1)
    expect(line({ kind: 'depends-on', dependency: 'prod' })).toBe('  package_a --> package_b')
    expect(line({ kind: 'depends-on', dependency: 'dev' })).toBe('  package_a -.->|"dev"| package_b')
    expect(line({ kind: 'built-from' })).toBe('  package_a -.->|"built from"| package_b')
    expect(line({ kind: 'starts-after' })).toBe('  package_a -.->|"starts after"| package_b')
    expect(line({ kind: 'uses', variables: ['A', 'B', 'C', 'D'] })).toBe('  package_a -->|"A, B +2"| package_b')
  })

  it('cannot be closed or extended by a repository name', () => {
    const block = renderMermaidBlock(graph([pkg('```\n<script>', 'x'), pkg('y"]\n  click y "javascript:0"', 'y')]))
    expect(block.match(/```/g)).toHaveLength(2)
    expect(block).not.toContain('<script>')
    expect(block).not.toMatch(/^\s*click/m)
  })
})

describe('the diagram in the report', () => {
  it('is in the full report, not in the parts an assistant asks for', () => {
    expect(renderMarkdown(sampleScanResult())).toContain('```mermaid\nflowchart LR\n')
    expect(renderMarkdown(sampleScanResult(), { sections: ['architecture'] })).not.toContain('```mermaid')
  })

  it('is left out when nothing is connected or it would be unreadable', () => {
    const none = { ...sampleScanResult(), workspace: null }
    none.environment = { ...none.environment, variables: [] }
    none.databases = { databases: [], orms: [] }
    expect(renderMarkdown(none)).not.toContain('```mermaid')
    const big = sampleScanResult()
    const packages = Array.from({ length: 61 }, (_, i) => ({
      name: `p${i}`,
      path: `packages/p${i}`,
      ecosystem: 'node' as const,
    }))
    big.workspace = { tools: [], patterns: [], packages }
    const report = renderMarkdown(big)
    expect(report).not.toContain('```mermaid')
    expect(report).toContain('Print it with `repolens graph`')
  })
})

describe('the README', () => {
  it.each(['README.md', 'README.pt-BR.md'])(
    '%s shows what repolens graph prints for the demo project',
    async (file) => {
      const text = fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
      expect(text).toContain(renderMermaidBlock(buildGraph(await scanFixture('monorepo'))))
    },
  )
})
