/**
 * Render real RepoLens terminal output as SVG "screenshots" for the README.
 *
 *   node scripts/screenshot.ts
 *
 * Scans a copy of test/fixtures/monorepo (committed to a throwaway Git repo so
 * the Git section is realistic), runs the CLI in-process with colors forced on,
 * and converts the ANSI output to SVG. Nothing is mocked: the images show
 * exactly what this version of RepoLens prints. The one exception is setup's
 * view of the machine (which programs are installed, the active Node.js), kept
 * fixed so the image doesn't depend on where it was generated. The MCP image
 * shows one real tool call answered by `repolens mcp`, and the text the
 * assistant receives. The vulnerabilities image scans a small PHP API with a
 * Go worker, pinned to versions that missed security releases.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { main } from '../src/cli/main.ts'
import type { SetupHost } from '../src/setup/host.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const COLUMNS = 92

const THEME = {
  background: '#0d1117',
  chrome: '#161b22',
  border: '#30363d',
  foreground: '#e6edf3',
  dim: '#8b949e',
  colors: {
    31: '#ff7b72',
    32: '#3fb950',
    33: '#d29922',
    34: '#58a6ff',
    35: '#bc8cff',
    36: '#39c5cf',
    90: '#8b949e',
  } as Record<number, string>,
}

interface Span {
  text: string
  color?: string
  bold: boolean
  dim: boolean
}

function parseAnsi(line: string): Span[] {
  const spans: Span[] = []
  let color: string | undefined
  let bold = false
  let dim = false
  // biome-ignore lint/suspicious/noControlCharactersInRegex: parsing ANSI escape sequences
  const pattern = /\u001b\[([0-9;]*)m/g
  let last = 0
  for (let match = pattern.exec(line); match !== null; match = pattern.exec(line)) {
    if (match.index > last) spans.push({ text: line.slice(last, match.index), color, bold, dim })
    for (const code of (match[1] || '0').split(';').map(Number)) {
      if (code === 0) {
        color = undefined
        bold = false
        dim = false
      } else if (code === 1) bold = true
      else if (code === 2) dim = true
      else if (code === 22) {
        bold = false
        dim = false
      } else if (code === 39) color = undefined
      else if (THEME.colors[code]) color = THEME.colors[code]
    }
    last = pattern.lastIndex
  }
  if (last < line.length) spans.push({ text: line.slice(last), color, bold, dim })
  return spans
}

function escapeXml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function toSvg(command: string, output: string): string {
  const lines = [`$ ${command}`, '', ...output.replace(/\n+$/, '').split('\n')]
  const lineHeight = 20
  const charWidth = 8.4
  const padX = 20
  const top = 48
  const width = Math.ceil(COLUMNS * charWidth + padX * 2)
  const height = top + lines.length * lineHeight + 16

  const rows = lines.map((line, index) => {
    const y = top + index * lineHeight + 14
    const spans =
      index === 0
        ? [
            { text: '$ ', color: THEME.dim, bold: false, dim: false },
            { text: command, bold: true, dim: false },
          ]
        : parseAnsi(line)
    const tspans = spans
      .map((span: Span) => {
        const fill = span.color ?? (span.dim ? THEME.dim : THEME.foreground)
        const weight = span.bold ? ' font-weight="700"' : ''
        const opacity = span.dim && span.color ? ' fill-opacity="0.75"' : ''
        return `<tspan fill="${fill}"${weight}${opacity}>${escapeXml(span.text)}</tspan>`
      })
      .join('')
    return `    <text x="${padX}" y="${y}" xml:space="preserve">${tspans}</text>`
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Terminal output of ${escapeXml(command)}">
  <rect width="${width}" height="${height}" rx="10" fill="${THEME.background}" stroke="${THEME.border}"/>
  <rect width="${width}" height="32" rx="10" fill="${THEME.chrome}"/>
  <rect y="22" width="${width}" height="10" fill="${THEME.chrome}"/>
  <circle cx="20" cy="16" r="6" fill="#ff5f57"/>
  <circle cx="40" cy="16" r="6" fill="#febc2e"/>
  <circle cx="60" cy="16" r="6" fill="#28c840"/>
  <g font-family="ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace" font-size="14">
${rows.join('\n')}
  </g>
</svg>
`
}

/** A machine with every tool setup needs and the Node.js version the fixture pins. */
const DEMO_HOST: SetupHost = {
  which: async (program) => `/usr/local/bin/${program}`,
  run: async () => {
    throw new Error('screenshots never run anything')
  },
  read: async () => 'v22.20.0',
}

async function capture(argv: string[], cwd: string): Promise<string> {
  let stdout = ''
  await main(argv, {
    setupHost: DEMO_HOST,
    stdout: { write: (chunk: string) => (stdout += chunk), isTTY: true, columns: COLUMNS },
    stderr: { write: () => true, isTTY: false },
    env: { FORCE_COLOR: '1', TERM: 'xterm-256color' },
    cwd,
    platform: 'linux',
  })
  return stdout
}

/** One tool call to `repolens mcp`, as an assistant makes it, and the answer it gets. */
async function captureMcp(cwd: string, tool: string): Promise<string> {
  const stdin = new PassThrough()
  let stdout = ''
  const running = main(['mcp'], {
    stdin,
    stdout: { write: (chunk: string) => (stdout += chunk), isTTY: false },
    stderr: { write: () => true, isTTY: false },
    env: {},
    cwd,
    platform: 'linux',
  })
  stdin.end(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool } })}\n`)
  await running
  const text: string = JSON.parse(stdout).result.content[0].text
  const esc = '\u001b['
  return [
    `${esc}2m# Started by your MCP client. The assistant calls a tool:${esc}0m`,
    `${esc}36m→${esc}0m tools/call ${esc}1m${tool}${esc}0m`,
    `${esc}36m←${esc}0m ${esc}2mand reads the answer:${esc}0m`,
    '',
    text,
  ].join('\n')
}

const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repolens-screenshot-'))
const project = path.join(workDir, 'acme')
try {
  await fs.cp(path.join(ROOT, 'test/fixtures/monorepo'), project, { recursive: true })
  // Fixtures store .gitignore and package.json files under other names (see test/fixtures/README.md).
  const stored: Record<string, string> = { _gitignore: '.gitignore', '_package.json': 'package.json' }
  for (const entry of await fs.readdir(project, { recursive: true, withFileTypes: true })) {
    const real = stored[entry.name]
    if (entry.isFile() && real)
      await fs.rename(path.join(entry.parentPath, entry.name), path.join(entry.parentPath, real))
  }
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=demo', '-c', 'user.email=demo@repolens.invalid', ...args], {
      cwd: project,
      stdio: 'ignore',
    })
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('commit', '-qm', 'init', '--no-gpg-sign')
  git('remote', 'add', 'origin', 'https://github.com/acme/acme.git')

  await fs.mkdir(path.join(ROOT, 'assets'), { recursive: true })

  const shop = path.join(workDir, 'shop-api')
  const shopFiles: Record<string, string> = {
    'composer.json': '{\n  "name": "acme/shop-api",\n  "require": { "php": "^8.3" }\n}\n',
    Dockerfile: 'FROM php:8.3.10-fpm\nWORKDIR /var/www\nCOPY . .\n',
    '.github/workflows/ci.yml':
      'name: CI\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: shivammathur/setup-php@v2\n        with:\n          php-version: "8.3.10"\n      - run: composer test\n',
    'worker/go.mod': 'module acme/worker\n\ngo 1.26\n',
    'worker/Dockerfile': 'FROM golang:1.26.2-alpine\nWORKDIR /src\nCOPY . .\nRUN go build -o /worker .\n',
  }
  for (const [file, text] of Object.entries(shopFiles)) {
    await fs.mkdir(path.dirname(path.join(shop, file)), { recursive: true })
    await fs.writeFile(path.join(shop, file), text)
  }
  // A project that uses its company's own framework, linter and images, described by a plugin.
  const plugins = path.join(workDir, 'storefront')
  const pluginFiles: Record<string, unknown> = {
    'package.json': {
      name: 'storefront',
      dependencies: { '@acme/web': '^3.1.0' },
      devDependencies: { '@acme/check': '^1.4.0' },
    },
    'repolens.config.json': { plugins: ['tools/repolens-plugin.json'] },
    'tools/repolens-plugin.json': {
      name: 'acme',
      frameworks: [{ id: 'acme-web', name: 'Acme Web', category: 'fullstack', dependencies: ['@acme/web'] }],
      tools: [{ id: 'acme-check', name: 'Acme Check', kind: 'linter', dependencies: ['@acme/check'] }],
      images: [
        { id: 'postgresql', images: ['registry.acme.dev/platform/pg'] },
        { id: 'acme-queue', name: 'Acme Queue', kind: 'queue', images: ['acme/queue'] },
      ],
    },
    // JSON is YAML too.
    'compose.yaml': {
      services: { db: { image: 'registry.acme.dev/platform/pg:17' }, jobs: { image: 'acme/queue:2' } },
    },
  }
  for (const [file, content] of Object.entries(pluginFiles)) {
    await fs.mkdir(path.dirname(path.join(plugins, file)), { recursive: true })
    await fs.writeFile(path.join(plugins, file), JSON.stringify(content, null, 2))
  }
  const withPlugin = await capture([], plugins)
  await fs.writeFile(path.join(ROOT, 'assets', 'demo-plugins.svg'), toSvg('repolens', withPlugin))
  console.log(`wrote assets/demo-plugins.svg (${withPlugin.split('\n').length} lines)`)

  const vulnerabilities = await capture(['doctor'], shop)
  await fs.writeFile(path.join(ROOT, 'assets', 'demo-vulnerabilities.svg'), toSvg('repolens doctor', vulnerabilities))
  console.log(`wrote assets/demo-vulnerabilities.svg (${vulnerabilities.split('\n').length} lines)`)
  for (const [name, argv] of [
    ['scan', []],
    ['doctor', ['doctor']],
    ['graph', ['graph']],
    ['mcp', ['mcp']],
    ['setup', ['setup', '--dry-run']],
  ] as const) {
    // Setup is for a fresh clone, which has no local .env yet (the fixture keeps one for the other images).
    if (name === 'setup') await fs.rm(path.join(project, '.env'), { force: true })
    const output = name === 'mcp' ? await captureMcp(project, 'get_services') : await capture([...argv], project)
    const command = ['repolens', ...argv].join(' ')
    await fs.writeFile(path.join(ROOT, 'assets', `demo-${name}.svg`), toSvg(command, output))
    console.log(`wrote assets/demo-${name}.svg (${output.split('\n').length} lines)`)
  }
} finally {
  await fs.rm(workDir, { recursive: true, force: true })
}
