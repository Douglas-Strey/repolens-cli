import type { Style } from '../output/style.ts'
import type { Command } from './args.ts'

const REPO_URL = 'https://github.com/Douglas-Strey/repolens-cli'

export function mainHelp(s: Style, version: string): string {
  return `${s.bold('RepoLens')} ${s.dim(`v${version}`)}
Understand any repository in seconds. Static, local, no telemetry.

${s.bold('Usage')}
  repolens [path] [options]                Scan a repository (default command)
  repolens doctor [path] [options]         Check for setup problems and inconsistencies
  repolens report [path] [options]         Generate a Markdown report
  repolens graph [path] [options]          Draw how packages and services fit together (Mermaid)
  repolens setup [path] [options]          Set up the project: env file, services, dependencies
  repolens agent [init] [path] [options]   Generate context for coding agents ${s.dim('(experimental)')}
  repolens config [path]                   Show the configuration files and settings in effect
  repolens mcp [path] [options]            Serve the scan to AI assistants over MCP (stdio)
  repolens help [command]                  Show help for a command

${s.bold('Options')}
  -C, --cwd <path>       Directory to scan ${s.dim('(default: current directory)')}
      --json             Print machine-readable JSON
      --markdown         Print a Markdown report
  -o, --output <file>    Write output to a file instead of stdout
  -q, --quiet            Only print what needs attention
  -v, --verbose          Show low-confidence findings, evidence and technical details
      --max-files <n>    Stop indexing after n files ${s.dim('(default: 100000)')}
      --config <file>    Use this config file instead of the project's repolens.config.json
      --no-config        Ignore every config file ${s.dim('(user and project)')}
      --color            Force colors, even when not writing to a terminal
      --no-color         Disable colors ${s.dim('(NO_COLOR is also respected)')}
  -V, --version          Print the version
  -h, --help             Show help ${s.dim('(repolens <command> --help for a command)')}

${s.bold('Environment')}
  NO_COLOR, FORCE_COLOR  Disable or force colors
  REPOLENS_ASCII=1       Use ASCII symbols instead of Unicode, also in --output files
  REPOLENS_CONFIG        Path of the user config file ${s.dim('(default: ~/.config/repolens/config.json)')}
  REPOLENS_DEBUG=1       Print timings and skipped files to stderr
  COLUMNS                Output width when stdout is not a terminal

${s.bold('Examples')}
  ${s.cyan('npx @douglas-strey/repolens')}
  ${s.cyan('repolens --json > repolens.json')}
  ${s.cyan('repolens ../another-project')}
  ${s.cyan('repolens doctor --strict')}
  ${s.cyan('repolens report --output repolens.md')}
  ${s.cyan('repolens setup --dry-run')}

${s.bold('Exit codes')}
  0  Success
  1  doctor found problems at or above the --fail-on level, or setup didn't finish
  2  Invalid usage, unreadable directory, or an output file that couldn't be written
  3  Unexpected internal error

RepoLens never uploads your code and never prints secret values. Only doctor --online uses
the network, to look package names and versions up in OSV.dev. Only setup runs commands,
and only the ones it shows you first; every other command only reads files.
Docs: ${REPO_URL}#readme
`
}

const COMMAND_HELP: Record<Command, (s: Style) => string> = {
  scan: (s) => `${s.bold('repolens scan')} [path] [options]

Scan a repository and print an overview: stack, workspace, services,
environment variables, scripts, routes, CI and potential issues.
This is the default command, so ${s.cyan('repolens')} and ${s.cyan('repolens scan')} are the same.

Always exits with 0 when the scan completes, so it never breaks CI.

${s.bold('Options')}
  --json, --markdown, -o/--output, -q/--quiet, -v/--verbose, -C/--cwd, --color, --no-color
      --max-files <n>    Stop indexing after n files ${s.dim('(default: 100000)')}
`,
  doctor: (s) => `${s.bold('repolens doctor')} [path] [options]

Look for setup problems: undocumented environment variables, conflicting
runtime versions, competing lockfiles, tracked .env files, Docker port
conflicts, deprecated configuration and more. Every finding has a stable code
(e.g. ENV_UNDOCUMENTED) so you can script against it.

${s.bold('Options')}
      --fail-on <level>  Exit with 1 when a finding is at least this severe:
                         error ${s.dim('(default)')}, warning, info, never
                         ${s.dim('(the default can be set with doctor.failOn in a config file)')}
      --strict           Same as --fail-on warning
      --online           Also look your locked dependencies up in OSV.dev.
                         ${s.dim('Sends package names and versions; nothing else.')}
      --json             Print checks and diagnostics as JSON
  -q, --quiet            Hide passing categories and hints
  -o, --output <file>    Write the result to a file

For a Markdown version, use ${s.cyan('repolens report')}: it lists every finding.
`,
  report: (s) => `${s.bold('repolens report')} [path] [options]

Generate a Markdown report for onboarding, audits, documentation, or to hand to
an AI assistant. Prints to stdout unless --output is given.

${s.bold('Options')}
  -o, --output <file>    Write the report to a file
  -v, --verbose          Include low-confidence findings and evidence

For JSON, use ${s.cyan('repolens --json')}.
`,
  graph: (s) => `${s.bold('repolens graph')} [path] [options]

Draw how the project fits together as a Mermaid flowchart: the packages and how
they depend on each other, the Docker Compose services and databases they use,
and which services are built from which package. GitHub, GitLab and VS Code
render Mermaid in Markdown files.

Every arrow comes from something the repository declares: a dependency, a
variable that points at a published port, a database driver or ORM config, a
build context, depends_on. Links that could mean two things are left out.

${s.bold('Options')}
      --markdown         Wrap the diagram in a Markdown code block
      --json             Print the nodes and edges as JSON
  -o, --output <file>    Write the diagram to a file
  -v, --verbose          Include low-confidence findings

${s.bold('Examples')}
  ${s.cyan('repolens graph --markdown >> README.md')}
  ${s.cyan('repolens graph -o architecture.mmd')}
`,
  setup: (s) => `${s.bold('repolens setup')} [path] [options]

Set up a freshly cloned project: create the local env file from the example,
start the backing services with Docker Compose, and install dependencies.

Setup prints the exact commands first, with what else they run (install
lifecycle scripts, images Compose pulls or builds), and asks before running
anything. It never overwrites an existing env file, never fills in values, and
leaves project scripts (make setup, pnpm db:up) for you to run.

${s.bold('Options')}
      --dry-run          Show the plan and stop
  -y, --yes              Run the plan without asking ${s.dim('(for CI and scripts)')}
      --ignore-scripts   Install without running lifecycle scripts, the
                         project's or its dependencies'

Exits with 1 when a step fails, a tool is missing, the active Node.js version
doesn't match the project, or you answer no.
`,
  agent: (s) => `${s.bold('repolens agent')} [init] [path] [options]  ${s.dim('(experimental)')}

Generate concise, structured context about the repository for coding agents
(Claude Code, Codex, Cursor, and others). Never includes secret values.

  repolens agent             Print agent-context.md to stdout
  repolens agent init        Write .repolens/*.md into the project

${s.bold('Options')}
  -o, --output <path>    agent: the file to write agent-context.md to, or an
                         existing directory to write it into
                         agent init: the directory for the generated files
                         ${s.dim('(default: <project>/.repolens)')}
  -f, --force            agent init: overwrite files that were not generated by RepoLens

Review generated files before committing them.
`,
  config: (s) => `${s.bold('repolens config')} [path] [options]

Show which configuration files RepoLens reads for a directory and the
settings in effect after merging them:

  1. your user config ${s.dim('(~/.config/repolens/config.json, or $REPOLENS_CONFIG)')}
  2. the project's repolens.config.json ${s.dim('(or the "repolens" key of package.json)')},
     or the file given with --config

Later files take precedence, and command-line options override them all. It
also lists the plugins those files name and what each one adds.

${s.bold('Options')}
      --json             Print the files and settings as JSON
      --config <file>    Use this file instead of the project's own
      --no-config        Ignore every config file

Docs: https://github.com/Douglas-Strey/repolens-cli/blob/main/docs/configuration.md
`,
  mcp: (s) => `${s.bold('repolens mcp')} [path] [options]

Run a Model Context Protocol server over stdin and stdout, so an AI assistant
(Claude Code, Codex, Cursor, and others) can ask about the project directly.
Your MCP client starts this command; you don't run it by hand.

Tools: get_project_overview, get_services, get_environment_variables,
get_routes, get_scripts, get_diagnostics. Each one scans the files as they are
when it is called, optionally in a subdirectory of [path], and never returns
environment variable values.

${s.bold('Options')}
      --max-files <n>    Stop indexing after n files ${s.dim('(default: 100000)')}
      --config <file>    Use this config file instead of the project's own
      --no-config        Ignore every config file

${s.bold('Examples')}
  ${s.cyan('claude mcp add repolens -- npx -y @douglas-strey/repolens mcp')}
  ${s.cyan('codex mcp add repolens -- npx -y @douglas-strey/repolens mcp')}

Docs: https://github.com/Douglas-Strey/repolens-cli/blob/main/docs/cli.md#repolens-mcp
`,
  help: (s) => `${s.bold('repolens help')} [command]

Show help for a command: scan, doctor, report, graph, setup, agent, config, mcp.
`,
}

export function commandHelp(command: Command, s: Style): string {
  return COMMAND_HELP[command](s)
}
