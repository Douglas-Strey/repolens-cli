<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img alt="RepoLens" src="assets/logo-light.svg" width="340">
  </picture>
</p>

<h3 align="center">Entenda qualquer repositório em segundos.</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/@douglas-strey/repolens"><img alt="versão no npm" src="https://img.shields.io/npm/v/@douglas-strey/repolens?color=0969da"></a>
  <a href="https://github.com/Douglas-Strey/repolens-cli/actions/workflows/ci.yml"><img alt="status do CI" src="https://github.com/Douglas-Strey/repolens-cli/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Node.js 22 ou mais recente" src="https://img.shields.io/badge/node-%3E%3D22-417e38">
  <a href="LICENSE"><img alt="licença MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Sem telemetria" src="https://img.shields.io/badge/telemetry-none-2da44e">
</p>

<p align="center"><a href="README.md">English</a> · <b>Português (Brasil)</b></p>

O RepoLens lê uma base de código e mostra como as peças se encaixam: a stack, o que precisa
estar rodando, quais variáveis de ambiente você precisa, como iniciar o projeto e o que está
mal configurado.

**Não precisa configurar nada. Sem upload para a nuvem. Sem API de IA. Ele nunca executa o
seu código.**

```sh
npx @douglas-strey/repolens
```

<p align="center">
  <img src="assets/demo-scan.svg" alt="Saída do RepoLens para um monorepo pnpm + Turborepo: tipo de projeto, linguagens, gerenciador de pacotes, runtimes, frameworks por pacote, pacotes do workspace, um início rápido sugerido, serviços Docker com portas, bancos de dados, variáveis de ambiente, scripts, rotas de API, jobs de CI, ferramentas e um possível problema" width="760">
</p>

## Por quê

Entrar em um projeto costuma começar com 20 minutos de arqueologia. Qual gerenciador de
pacotes? Qual versão do Node, e por que o Dockerfile discorda do `.nvmrc`? O que precisa
estar rodando localmente? Quais variáveis de ambiente o código realmente lê, e por que aquela
ali não está no `.env.example`?

O RepoLens faz esse levantamento por você, lendo apenas os arquivos do repositório.

## Início rápido

```sh
npx @douglas-strey/repolens          # visão geral do diretório atual
npx @douglas-strey/repolens doctor   # problemas de setup, com correções sugeridas
npx @douglas-strey/repolens graph    # diagrama dos pacotes e serviços (Mermaid)
npx @douglas-strey/repolens setup    # prepara um clone novo: arquivo de env, serviços, dependências
npx @douglas-strey/repolens ../other-repo --json
```

Ou instale para usar o comando mais curto, `repolens`:

```sh
brew install douglas-strey/tap/repolens   # macOS e Linux (Homebrew)
npm install -g @douglas-strey/repolens    # qualquer sistema com Node.js 22+
```

Funciona em macOS, Linux e Windows. O pacote npm precisa do Node.js 22 ou mais recente; o
Homebrew instala o Node para você.

Acabou de clonar? O [`repolens setup`](#repolens-setup) cria o arquivo de env a partir do
exemplo, sobe os serviços de apoio e instala as dependências, depois de mostrar exatamente o
que vai executar.

> **Vai analisar um repositório em que você não confia?** Rode o RepoLens *fora* dele, por
> exemplo `cd ~ && npx @douglas-strey/repolens ~/path/to/repo`, ou use uma instalação
> global. Quando o `npx` roda dentro de um repositório, o próprio npm respeita o `.npmrc` e
> o `node_modules` desse repositório, que podem trocar o pacote por outro antes mesmo de o
> RepoLens iniciar.

## O que ele mostra

| | |
| --- | --- |
| **Projeto** | Tipo (monorepo, app, biblioteca, CLI), linguagens, gerenciador de pacotes, versões de runtime, pacotes `main` do Go e comandos `bin`, branch e remote do Git |
| **Frameworks** | Por pacote do workspace, com a versão e a evidência por trás de cada detecção |
| **Workspace** | Workspaces do pnpm / npm / Yarn / Bun, Turborepo, Nx, Lerna, `go.work`, com o framework de cada pacote |
| **Início rápido** | Primeiros comandos sugeridos: copiar o arquivo env, subir os serviços do Compose, instalar, rodar |
| **Serviços** | Serviços do Docker Compose com imagens, portas publicadas e perfis, além de Dockerfiles (imagens base, estágios, portas expostas) |
| **Bancos de dados** | PostgreSQL, MySQL, MongoDB, Redis, SQLite e outros, a partir de drivers, imagens do Compose, URLs em variáveis de ambiente e configuração do Prisma / Drizzle / TypeORM, além do ORM em uso |
| **Ambiente** | Todas as variáveis: está definida no `.env`, documentada no `.env.example`, usada no código? **Só os nomes**; os valores nunca são exibidos |
| **Scripts** | Scripts do package.json com o comando exato para rodá-los, além de Makefile, justfile, Taskfile e tasks do Deno |
| **Rotas** | Rotas de API e páginas de Nuxt, Next.js, Express, Fastify, NestJS, Hono, Gin, Echo, chi, Fiber, Gorilla mux e `net/http` |
| **CI** | Workflows e o que cada job faz (lint, test, build, deploy, …) |
| **Ferramentas** | Frameworks de teste, linters, formatadores, type checkers, hooks do Git e ferramentas de build |

Use `--verbose` para ver achados de baixa confiança, a evidência por trás de cada detecção e
todas as variáveis, rotas e scripts.

## `repolens doctor`

O `doctor` roda 36 verificações de problemas que fazem equipes perderem tempo. Cada achado
tem um código estável, uma explicação de uma linha e uma correção sugerida:

<p align="center">
  <img src="assets/demo-doctor.svg" alt="Saída do repolens doctor: verificações agrupadas por categoria, com um aviso de ambiente e uma correção sugerida" width="760">
</p>

Algumas das coisas que ele detecta:

- variáveis de ambiente **usadas no código mas ausentes do `.env.example`**, e variáveis documentadas que nada lê
- **arquivos `.env` rastreados pelo Git**, ou não cobertos pelo `.gitignore`
- uma **credencial real commitada no `.env.example`** (chaves da AWS, tokens do GitHub, chaves live do Stripe, …), reportada só pelo nome da variável
- segredos expostos ao navegador (`NEXT_PUBLIC_…SECRET`, `VITE_…PASSWORD`)
- **`package-lock.json` ao lado de `pnpm-lock.yaml`**, ou um lockfile que contradiz o `packageManager`
- **versões de runtime com vulnerabilidades conhecidas**: um PHP, Node.js ou Go fixado numa release mais antiga que a última release de segurança da sua linha
- **versões do Node que não batem** entre `.nvmrc`, `.node-version`, `engines`, Dockerfiles e CI, e versões em fim de vida
- um `go.mod` que pede um Go mais novo do que a imagem Docker ou o CI fornecem
- **dois serviços do Compose publicando a mesma porta**, e `DATABASE_URL` apontando para 5433 enquanto o Postgres está publicado na 5432
- entradas `env_file` que não existem, chaves `version:` obsoletas no Compose
- `turbo.json` ainda usando `pipeline` no Turborepo 2, `.eslintrc` legado com ESLint 9+, configuração de workspace duplicada
- arquivos de configuração com erro de parse

Veja todas as verificações em [docs/pt-BR/diagnostics.md](docs/pt-BR/diagnostics.md).

```sh
repolens doctor              # código de saída 1 se houver erros
repolens doctor --strict     # também falha com avisos
repolens doctor --online     # também verifica as dependências no OSV.dev
repolens doctor --json       # para scripts e CI
```

Uma análise simples com `repolens` sempre termina com código de saída 0 quando é concluída,
então colocá-la no log do CI nunca quebra um build. Para barrar o build, use o `doctor`:

```yaml
- run: npx --yes @douglas-strey/repolens doctor --fail-on error
```

### Vulnerabilidades conhecidas nos seus runtimes

Uma release de segurança só protege os projetos que atualizam. O `doctor` lê todos os
lugares em que um projeto fixa o seu runtime, de Dockerfiles a passos de CI e arquivos de
versão, e avisa quando essa versão tem vulnerabilidades conhecidas. A imagem do PHP que
ficou esquecida num Dockerfile aparece no mesmo dia em que a correção sai:

<p align="center">
  <img src="assets/demo-vulnerabilities.svg" alt="Saída do repolens doctor: um erro para o PHP 8.3.10, fixado no workflow de CI e no Dockerfile, que perdeu 12 releases de segurança classificadas até crítica, com os CVEs corrigidos no PHP 8.3.38 e o link do anúncio, e um aviso para uma imagem do Go 1.26.2 que perdeu 8 releases de segurança" width="760">
</p>

- **PHP, Node.js e Go.** Uma versão exata mais antiga que a última release de segurança da
  sua linha é reportada com quantas correções ela perdeu, a severidade que o projeto deu a
  elas, os CVEs e a versão para a qual atualizar.
- **Uma correção crítica reprova a execução.** Perder uma correção classificada como
  crítica é um erro, então o `repolens doctor` sai com 1 no CI; as outras correções
  perdidas são avisos. A configuração do próprio repositório não pode desativar nem
  rebaixar a verificação.
- **Direto da fonte, e continua offline.** As releases de segurança vêm do php.net, dos
  posts de segurança do Node.js e do histórico de releases do Go, numa tabela que vem com o
  RepoLens e é atualizada a cada release. A análise não faz nenhuma requisição de rede,
  então atualizar o RepoLens é o jeito de receber os avisos mais recentes.
- **Só versões realmente fixadas.** `php:8.3-fpm`, `^8.3` e as faixas de `engines`
  acompanham o patch mais recente e não são reportadas; `php:8.3.10-fpm` é.
- **As suas dependências também, quando você pede.** O `repolens doctor --online` consulta
  no [OSV.dev](https://osv.dev) cada versão exata dos seus lockfiles (npm, pnpm, Yarn,
  Bun, Composer, módulos Go) e reporta os advisories com a versão que os corrige. É a
  única parte do RepoLens que usa a rede, e ela envia nomes e versões de pacotes, mais
  nada.

Detalhes em [docs/pt-BR/diagnostics.md](docs/pt-BR/diagnostics.md#runtime_vulnerable).

## `repolens graph`

Como os pacotes dependem uns dos outros, e qual deles fala com qual banco? O `graph` desenha
isso como um fluxograma [Mermaid](https://mermaid.js.org), que o GitHub, o GitLab e o
VS Code mostram dentro de um arquivo Markdown:

<p align="center">
  <img src="assets/demo-graph.svg" alt="Saída do repolens graph: um fluxograma Mermaid com os pacotes do workspace e os seus frameworks, os serviços do Docker Compose, e setas para as dependências entre pacotes e para as variáveis DATABASE_URL e REDIS_URL que ligam a API ao Postgres e ao Redis" width="760">
</p>

No GitHub, essa saída vira:

```mermaid
flowchart LR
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
```

- **Pacotes, serviços e bancos numa imagem só:** qual pacote do workspace depende de qual,
  os serviços do Compose e os bancos que cada um usa, os serviços construídos a partir de
  um pacote, e o `depends_on`.
- **Só o que o repositório declara.** Uma seta vem de um manifesto, de uma variável que
  aponta para uma porta publicada, de um driver de banco ou config de ORM, ou de um contexto
  de build. Uma ligação que poderia significar duas coisas fica de fora, em vez de ser
  adivinhada.
- **Seguro para commitar.** As variáveis aparecem pelo nome, nunca pelo valor, e a saída é
  determinística, então o diagrama só muda quando o projeto muda.
- **No relatório também.** O `repolens report` inclui o diagrama na seção de arquitetura.

```sh
repolens graph                        # código Mermaid
repolens graph --markdown >> README.md   # num bloco de código Markdown
repolens graph -o architecture.mmd    # para um arquivo
repolens graph --json                 # nós e arestas, para outras ferramentas
```

Detalhes em [docs/pt-BR/cli.md](docs/pt-BR/cli.md#repolens-graph).

## `repolens setup`

Acabou de clonar um projeto? O `setup` faz o início rápido por você: cria o seu arquivo de
env local a partir do exemplo, sobe os serviços de apoio com o Docker Compose e instala as
dependências (npm, pnpm, Yarn, Bun ou módulos Go). Experimente primeiro com `--dry-run` para
ver o plano sem executar nada:

<p align="center">
  <img src="assets/demo-setup.svg" alt="Saída do repolens setup --dry-run: um plano que copia .env.example para .env e roda pnpm install, listando o script postinstall que ele dispara, com o script db:up do próprio projeto deixado para o desenvolvedor" width="760">
</p>

Instalar dependências executa código do projeto e das dependências, então o setup é
transparente sobre isso:

- **Ele mostra o plano antes**, incluindo cada script de ciclo de vida de instalação que o
  projeto define (`postinstall`, `prepare`, …) e as imagens que o Compose vai baixar ou
  construir.
- **Ele pergunta antes de executar qualquer coisa.** Responda `y` para seguir; sem um
  terminal, ele se recusa a rodar a menos que você passe `--yes`.
- **Ele só executa comandos que ele mesmo monta.** Scripts do projeto, como `make setup` ou
  `pnpm db:up`, aparecem em "Skipped" para você rodar.
- **Ele nunca mexe nos seus valores.** Um `.env` existente é preservado, e um novo nunca é
  preenchido.
- **Ele confere a sua versão do Node.js** com o `engines.node` antes de instalar, e para no
  primeiro passo que falhar. Rodar de novo é seguro.

```sh
repolens setup                    # mostra o plano, pergunta e depois executa
repolens setup --dry-run          # só mostra o plano
repolens setup --ignore-scripts   # instala sem scripts de ciclo de vida (código não confiável)
repolens setup --yes              # não pergunta (CI, scripts)
```

Ao terminar, o setup diz se o `repolens doctor` ainda encontra problemas e como iniciar o
projeto. Detalhes em [docs/pt-BR/cli.md](docs/pt-BR/cli.md#repolens-setup) e
[docs/pt-BR/security.md](docs/pt-BR/security.md#7-o-repolens-setup-executa-só-o-que-mostra-para-você).

## `repolens mcp`

Deixe o seu assistente de IA perguntar ao RepoLens sobre o projeto. O `repolens mcp` é um
servidor [Model Context Protocol](https://modelcontextprotocol.io): o Claude Code, o Codex,
o Cursor e outros clientes MCP o iniciam e chamam as ferramentas dele sempre que precisam entender
como o projeto se organiza, em vez de ler dezenas de arquivos para descobrir:

<p align="center">
  <img src="assets/demo-mcp.svg" alt="repolens mcp respondendo a uma chamada da ferramenta get_services: os serviços do Docker Compose com imagens e portas, o comando que os sobe, os bancos de dados e o ORM, como o texto em Markdown que o assistente recebe" width="760">
</p>

- **Seis ferramentas:** `get_project_overview`, `get_services`, `get_environment_variables`,
  `get_routes`, `get_scripts` e `get_diagnostics`. Cada uma responde com a parte
  correspondente do relatório em Markdown (ou JSON, se pedido), para o projeto inteiro ou
  um pacote (`path: "apps/web"`).
- **Sempre atual.** Cada chamada analisa os arquivos como estão, então as respostas
  acompanham as suas edições.
- **As mesmas garantias da CLI.** Só lê arquivos, reporta variáveis de ambiente pelo nome e
  nunca pelos valores, e não olha fora do projeto.
- **Nenhuma dependência extra.** O protocolo é implementado no próprio RepoLens e fala tanto
  a revisão atual do MCP quanto as anteriores.

Adicione ao Claude Code:

```sh
claude mcp add repolens -- npx -y @douglas-strey/repolens mcp
```

Ao Codex:

```sh
codex mcp add repolens -- npx -y @douglas-strey/repolens mcp
```

Ou ao Cursor, em `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "repolens": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@douglas-strey/repolens", "mcp", "${workspaceFolder}"]
    }
  }
}
```

Para repositórios em que você não confia, instale o RepoLens uma vez (`npm install -g
@douglas-strey/repolens`) e use `repolens mcp` como comando: o `npx` rodando dentro de um
repositório respeita o `.npmrc` dele. Detalhes em
[docs/pt-BR/cli.md](docs/pt-BR/cli.md#repolens-mcp).

## Configuração

O RepoLens não precisa de configuração. Para ajustá-lo, adicione um `repolens.config.json` ao
projeto (compartilhado com todo mundo que analisa o projeto, inclusive o CI) ou uma
configuração do usuário em `~/.config/repolens/config.json` (seus padrões em qualquer lugar):

```jsonc
{
  "$schema": "https://unpkg.com/@douglas-strey/repolens/schema/config.schema.json",
  "ignore": ["legacy/", "src/generated/"],        // sintaxe do .gitignore
  "doctor": {
    "failOn": "warning",                            // padrão para --fail-on
    "rules": { "ENV_UNUSED": "off", "LOCKFILE_MISSING": "error" }
  },
  "environment": { "provided": ["FLY_*"] }          // definidas pela plataforma, nunca "ausentes"
}
```

`repolens config` mostra quais arquivos se aplicam e as configurações em vigor, e
`--no-config` ignora todos eles. A configuração é JSON puro, que o RepoLens nunca executa, e
a configuração de um repositório não consegue desligar as verificações de segurança dele.
Veja [docs/pt-BR/configuration.md](docs/pt-BR/configuration.md).

### Plugins

O RepoLens não conhece o framework da sua empresa, nem sabe que
`registry.acme.dev/platform/pg` é PostgreSQL. Conte para ele num arquivo JSON e indique esse
arquivo em `"plugins"`, na configuração:

```json
{
  "name": "acme",
  "frameworks": [
    { "id": "acme-web", "name": "Acme Web", "category": "fullstack", "dependencies": ["@acme/web"] }
  ],
  "images": [{ "id": "postgresql", "images": ["registry.acme.dev/platform/pg"] }]
}
```

<p align="center">
  <img src="assets/demo-plugins.svg" alt="Saída do repolens para um projeto com um plugin: Acme Web listado como framework full-stack, uma imagem privada reconhecida como PostgreSQL, um serviço Acme Queue, Acme Check nos linters, e a nota de que um plugin foi aplicado" width="760">
</p>

- **Dados, nunca código.** Nada num plugin é executado, então analisar um repositório em que
  você não confia continua seguro mesmo quando ele traz o próprio plugin.
- **Só acrescenta.** Um plugin não substitui uma detecção embutida nem esconde um problema
  que o `doctor` encontra, e a saída avisa quando um foi aplicado.
- **Frameworks, ferramentas, imagens Docker e arquivos de configuração**, com autocompletar
  no editor pelo JSON Schema.

Como escrever e compartilhar um: [docs/pt-BR/plugins.md](docs/pt-BR/plugins.md).

## Saída JSON

```sh
repolens --json | jq '.environment.variables[] | select(.used and (.documented | not)) | .name'
repolens --json | jq '.routes.routes[] | "\(.method) \(.path)"'
```

A saída JSON é versionada (`"schemaVersion": 1`), determinística (sem timestamps, arrays
ordenados, só caminhos relativos) e documentada em
[docs/pt-BR/json-schema.md](docs/pt-BR/json-schema.md). Os tipos TypeScript são exportados
pelo pacote:

```ts
import { scan } from '@douglas-strey/repolens'

const result = await scan({ cwd: '/path/to/repo' })
console.log(result.frameworks.map((f) => f.name))
```

## Relatórios e contexto para agentes

`repolens report` gera o panorama completo em Markdown, útil para docs de onboarding,
auditorias técnicas ou para colar em um chat de IA:

```sh
repolens report --output REPOLENS.md
```

`repolens agent init` *(experimental)* gera um contexto curto e estruturado para agentes de
código como Claude Code, Codex, Cursor ou Copilot. Ele cobre os comandos a rodar, as
convenções que o RepoLens consegue sustentar com evidências ("use pnpm, não npm", "Node 22",
"o CI roda lint, test e build"), a estrutura, os serviços, os nomes das variáveis de ambiente
e os problemas conhecidos:

```sh
repolens agent init        # gera .repolens/*.md
repolens agent             # imprime agent-context.md no stdout
```

Aponte seu agente para ele no `AGENTS.md` ou no `CLAUDE.md`. Revise os arquivos antes de
commitá-los; eles nunca contêm valores de segredos.

## Tecnologias suportadas

| Área | Suporte |
| --- | --- |
| Linguagens | JavaScript, TypeScript e Go em profundidade. Contagem de arquivos para Python, Rust, Ruby, PHP, Java, Kotlin, Swift, C/C++, C#, Shell e outras |
| Gerenciadores de pacotes | npm, pnpm (incluindo catalogs), Yarn Classic e Berry, Bun, Go modules; `packageManager` e `devEngines` |
| Runtimes | Node.js (`.nvmrc`, `.node-version`, `.tool-versions`, mise, `engines`, Volta, `devEngines`, Dockerfiles, CI), Go, PHP (`composer.json`, `.php-version`, Dockerfiles, `setup-php`), Bun, Deno |
| Monorepos | Workspaces do pnpm, npm, Yarn e Bun, Turborepo, Nx, Lerna, `go.work` |
| Frameworks | Nuxt, Next.js, Remix, React Router, SvelteKit, Astro, Angular, React, Vue, Svelte, Solid, Preact, Qwik, Express, Fastify, NestJS, Koa, Hono, hapi, Elysia, AdonisJS, tRPC, Electron, React Native, Expo, Gatsby, Docusaurus, VitePress; Go: Gin, Echo, chi, Fiber, Gorilla mux, gRPC, `net/http` |
| Rotas | Nuxt (rotas de servidor e páginas, `srcDir`), Next.js (App Router e Pages Router, `basePath`, `pageExtensions`), Express, Fastify, NestJS, Hono, Gin, Echo, chi, Fiber, Gorilla mux, `net/http`; prefixos de router são resolvidos entre arquivos, inclusive routers Go passados para funções |
| Bancos de dados e ORMs | PostgreSQL, MySQL, MariaDB, SQLite/libSQL, MongoDB, Redis/Valkey, CockroachDB, SQL Server, ClickHouse e outros; Prisma, Drizzle, TypeORM, Sequelize, MikroORM, Kysely, Knex, Mongoose, GORM, Ent, sqlx, sqlc |
| Containers | Docker Compose (todos os nomes de arquivo, overrides e variantes, `include` e `extends` locais, sintaxe longa e curta), Dockerfiles (multi-stage, substituição de `ARG`) |
| CI | GitHub Actions, GitLab CI (com `include` local e `extends` de jobs), CircleCI, Forgejo/Gitea Actions; Azure Pipelines, Jenkins, Travis, Bitbucket, Buildkite, Drone e Woodpecker são listados |
| Ferramentas | Vitest, Jest, Mocha, AVA, `node:test`, Bun test, Playwright, Cypress, go test, pytest; ESLint, Biome, Oxlint, Prettier, golangci-lint, Ruff; Husky, Lefthook, lint-staged; Vite, webpack, Rollup, esbuild, tsup, tsdown e outras |

Outros repositórios continuam recebendo linguagens, targets de Makefile/justfile, CI, os
principais arquivos de configuração e as verificações genéricas do doctor. Sentiu falta de
algo? [Peça um detector](https://github.com/Douglas-Strey/repolens-cli/issues/new?template=detector_request.yml);
a maioria é uma entrada numa tabela e um teste.

## Privacidade e segurança

O RepoLens foi feito para ser a primeira coisa que você roda em um repositório que ainda não
conhece.

- **Ele nunca executa nada do repositório.** Nem scripts, nem arquivos de configuração (ele
  lê o `nuxt.config.ts` como texto), nem Docker. Ele nem sequer roda o `git`: a configuração
  do repositório pode fazer o `git` executar comandos arbitrários, então branch, remotes e
  arquivos rastreados são lidos direto do `.git/`. A única exceção é o `repolens setup`, que
  você roda de propósito: ele mostra cada comando e os scripts que eles vão disparar, e
  pergunta antes.
- **Ele nunca exibe valores de segredos.** O parser de `.env` guarda os nomes das variáveis e
  descarta os valores. O texto commitado que ele reproduz na saída (scripts, URLs de
  dependências, remotes do Git) é mascarado. A suíte de testes verifica que segredos
  sentinela nunca aparecem em nenhum formato de saída.
- **Ele só lê dentro do diretório que você indicar.** Links simbólicos são resolvidos e
  verificados, links simbólicos de diretório nunca são seguidos, e FIFOs, binários e
  arquivos enormes são pulados.
- **Sem telemetria, sem rede por padrão.** O RepoLens não faz nenhuma requisição de rede, a
  menos que você rode o `repolens doctor --online`, que envia nomes e versões de pacotes
  ao OSV.dev.

O modelo completo está em [docs/pt-BR/security.md](docs/pt-BR/security.md). Achou uma
brecha? Por favor, [reporte de forma privada](SECURITY.pt-BR.md).

## Como funciona

O RepoLens percorre o repositório uma vez, respeitando o `.gitignore` e pulando
`node_modules`, `vendor` e caches de build. Em seguida, **detectors** independentes leem o
que precisam por meio de um contexto compartilhado, com cache e isolado (sandbox), e cada um
produz uma seção do resultado. As **regras do doctor** verificam esses fatos, e os
**renderers** os transformam em saída para terminal, JSON, Markdown ou agentes.

```
walk (.gitignore-aware) → file index → detectors (parallel, memoized) → doctor rules → renderers
```

Todo achado incerto traz um nível de confiança e a sua evidência, e achados de baixa
confiança ficam ocultos, a menos que você peça por eles. As dependências de runtime são
`yaml`, `ignore` e `semver`, e nenhuma delas tem dependências próprias. Mais em
[docs/pt-BR/architecture.md](docs/pt-BR/architecture.md).

**Velocidade:** em um Apple M1 Max com Node.js 26, analisar este repositório (cerca de 420
arquivos) leva uns 35 ms, um monorepo sintético de 500 pacotes (3.000 arquivos) uns 250 ms,
e 3.000 pacotes (18.000 arquivos) cerca de 1,2 s. Rode `pnpm bench` para medir na sua
máquina.

## Roadmap

**v0.6 (atual)**: tudo o que está acima. JavaScript/TypeScript e Go em profundidade; saída
para terminal, JSON, Markdown e agentes; um servidor MCP para assistentes de IA; um diagrama
dos pacotes e serviços com o `repolens graph`; 36 verificações no doctor, incluindo
vulnerabilidades conhecidas nos runtimes fixados e, com `--online`, nas dependências
travadas; `repolens setup` para um clone novo; arquivos de configuração do usuário e do
projeto, com exceções por achado, a configuração da raiz de um monorepo e plugins que
acrescentam as suas próprias tecnologias.

**A seguir**
- Python (Django, Flask, FastAPI, uv/Poetry), Rust (workspaces do Cargo), PHP (Laravel, Composer)
- Mais rotas: SvelteKit, Remix / React Router, endpoints do Astro
- Enviar a fórmula para o `homebrew-core` (para que `brew install repolens` funcione sem o tap)

**Mais adiante**
- Extensões para editores

Nada desta lista existe ainda. Acompanhe no [quadro do roadmap](https://github.com/users/Douglas-Strey/projects/1),
onde cada item tem uma issue para você comentar se quiser ajudar a construí-lo, e o
[ROADMAP.pt-BR.md](ROADMAP.pt-BR.md) descreve cada um, com por onde começar e o tamanho do
trabalho. Ideias e votos são bem-vindos nas
[Discussions](https://github.com/Douglas-Strey/repolens-cli/discussions).

## Perguntas frequentes

**Por que o pacote npm se chama `@douglas-strey/repolens`?**
Os nomes `repolens` sem escopo no npm já estavam em uso ou eram parecidos demais com pacotes
existentes. O comando que você roda continua sendo `repolens`.

**Ele faz upload do meu código ou usa um modelo de IA?**
Não. Tudo acontece localmente, com análise estática. Não há conta nem chave de API, e não
há acesso à rede a menos que você rode o `repolens doctor --online`, que envia nomes e
versões de pacotes (nunca código) ao OSV.dev.

**É seguro usar em um repositório em que eu não confio?**
Esse é o principal objetivo do design: ele nunca executa código do projeto, arquivos de
configuração, hooks nem o `git`, e nunca lê fora do diretório analisado (exceto os metadados
do `.git` que o contém e a configuração da raiz do repositório quando você analisa um
subdiretório). O `repolens setup` é a exceção
que você escolhe usar: ele instala dependências, o que roda os scripts de instalação do
projeto, então ele os lista e pergunta antes (`--ignore-scripts` os pula). Veja
[docs/pt-BR/security.md](docs/pt-BR/security.md).

**Ele reportou algo errado ou deixou algo passar.**
Por favor, [abra uma issue](https://github.com/Douglas-Strey/repolens-cli/issues/new/choose)
com os nomes dos arquivos envolvidos. Rode com `--verbose` para ver a evidência por trás de
cada detecção.

**Qual a diferença para um linter?**
Linters verificam código. O RepoLens verifica como um repositório está montado: o setup que
define se um novo contribuidor consegue rodá-lo no primeiro dia.

## Contribuindo

Contribuições são muito bem-vindas, principalmente novos detectors e verificações do doctor.

```sh
pnpm install
pnpm test
pnpm dev -- ../some-project
```

Procurando uma primeira tarefa? As [good first issues](https://github.com/users/Douglas-Strey/projects/1/views/2) são
pequenas, independentes e ainda não têm dono. Depois leia o
[CONTRIBUTING.pt-BR.md](CONTRIBUTING.pt-BR.md) e o
[docs/pt-BR/creating-a-detector.md](docs/pt-BR/creating-a-detector.md).

## Licença

[MIT](LICENSE) © Douglas Strey
