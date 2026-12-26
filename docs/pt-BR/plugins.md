# Plugins

[English](../plugins.md) | **Português (Brasil)**

Um plugin ensina o RepoLens a reconhecer tecnologias que ele não conhece: o framework da sua
empresa, um linter interno, uma imagem Docker privada que roda PostgreSQL. É um arquivo JSON
com nomes e padrões de arquivo, o mesmo tipo de dado que o RepoLens usa nas detecções
embutidas.

**Um plugin é dado, nunca código.** O RepoLens lê, confere e procura os nomes que estão
nele; nada ali é executado. É isso que mantém segura a análise de um repositório em que você
não confia, mesmo quando o repositório traz o próprio plugin.

Se a tecnologia é pública, prefira [adicioná-la ao RepoLens](creating-a-detector.md), para
que todo mundo a receba. Costumam ser as mesmas poucas linhas.

## Use um plugin

Indique o arquivo em um [arquivo de configuração](configuration.md), com o caminho relativo
a ele:

```json
{ "plugins": ["tools/repolens-plugin.json"] }
```

O `repolens config` lista os plugins que se aplicam e o que cada um acrescenta.

Para compartilhar um plugin entre repositórios, publique o arquivo JSON em um pacote npm e
indique o caminho dele:

```json
{ "plugins": ["node_modules/@acme/repolens-plugin/plugin.json"] }
```

O RepoLens não instala nem baixa plugins. O arquivo precisa estar lá na hora da análise; se
não estiver, um aviso diz isso e a análise continua sem ele.

## Escreva um plugin

```json
{
  "$schema": "https://unpkg.com/@douglas-strey/repolens/schema/plugin.schema.json",
  "name": "acme",
  "frameworks": [
    {
      "id": "acme-web",
      "name": "Acme Web",
      "category": "fullstack",
      "dependencies": ["@acme/web"],
      "configs": ["acme.config.{js,ts}"]
    }
  ],
  "tools": [
    { "id": "acme-check", "name": "Acme Check", "kind": "linter", "dependencies": ["@acme/check"] }
  ],
  "images": [
    { "id": "postgresql", "images": ["registry.acme.dev/platform/pg"] },
    { "id": "acme-queue", "name": "Acme Queue", "kind": "queue", "images": ["acme/queue"] }
  ],
  "configFiles": [
    { "pattern": ".acme/deploy.json", "category": "deploy", "description": "Acme deployment" }
  ]
}
```

A linha `$schema` dá autocompletar e validação no seu editor. `name` é obrigatório; todas as
listas são opcionais.

### `frameworks`

| Campo | |
| --- | --- |
| `id`, `name` | Obrigatórios. Um id estável (letras minúsculas, dígitos, `.`, `_`, `-`) e o nome a mostrar. |
| `category` | Obrigatório: `frontend`, `backend`, `fullstack`, `mobile`, `desktop`, `static-site` ou `library`. |
| `dependencies` | Pacotes npm, ou módulos Go com `"ecosystem": "go"`. Qualquer um deles identifica o framework. |
| `configs` | Arquivos de configuração, relativos ao diretório de um pacote. |

É preciso ter `dependencies` ou `configs`. Versão, pacotes, confiança e evidências funcionam
como nos frameworks embutidos.

### `tools`

| Campo | |
| --- | --- |
| `id`, `name` | Obrigatórios, como acima. |
| `kind` | Obrigatório: `test`, `e2e`, `linter`, `formatter`, `typechecker`, `git-hooks`, `build`, `bundler`, `compiler`, `task-runner` ou `other`. Decide em que seção a ferramenta aparece. |
| `dependencies` | Pacotes npm ou módulos Go. |
| `pythonPackages` | Distribuições Python. |
| `configs` | Arquivos de configuração, relativos ao diretório de um pacote. |
| `packageJsonFields` | Chaves do primeiro nível do `package.json` que configuram a ferramenta. |

É preciso ter pelo menos um dos quatro últimos.

### `images`

O que um serviço do Docker Compose roda, pela imagem.

| Campo | |
| --- | --- |
| `id` | Obrigatório. Uma tecnologia que o RepoLens conhece (`postgresql`, `mysql`, `redis`, `rabbitmq`, …), ou uma nova. |
| `images` | Obrigatório. Nomes de imagem sem a tag. Um nome sem `/` corresponde à última parte de qualquer imagem. |
| `name`, `kind` | Obrigatórios para uma tecnologia nova. `kind` é `database`, `cache`, `queue`, `storage`, `search`, `mail`, `proxy`, `observability`, `app` ou `other`. |

Com um `id` conhecido, a sua imagem é tratada como a oficial: um serviço que roda
`registry.acme.dev/platform/pg` conta como PostgreSQL na seção de bancos de dados e no
[`repolens graph`](cli.md#repolens-graph).

### `configFiles`

Arquivos a listar entre os arquivos de configuração do projeto: um `pattern`, uma `category`
(`package`, `workspace`, `runtime`, `typescript`, `framework`, `build`, `test`, `lint`,
`format`, `docker`, `ci`, `environment`, `git`, `editor`, `deploy`, `database` ou `other`) e
uma `description` curta.

### Padrões de arquivo

`configs` e `pattern` são relativos à raiz e a cada diretório de pacote. A parte do diretório
é literal; o nome do arquivo pode usar `*`, `?` e `{a,b}`: `acme.config.*`,
`.acme/deploy.{json,yaml}`.

## O que um plugin não consegue fazer

- **Substituir uma detecção embutida.** Um `id` ou uma imagem que o RepoLens já conhece é
  ignorado, com um aviso.
- **Esconder um problema.** Plugins não mexem nas verificações do doctor.
- **Acrescentar rotas, ORMs, drivers de banco, seções da saída ou verificações do doctor.**
  Essas são contribuições para o próprio RepoLens
  ([criando um detector](creating-a-detector.md)).
- **Ler fora do repositório.** A configuração do próprio repositório só pode indicar plugins
  dentro dele. A sua configuração do usuário e um arquivo de `--config` podem indicar
  qualquer arquivo.

## Limites

Um arquivo de configuração pode indicar 20 plugins, cada um com até 256 KB. Um plugin pode
ter 100 definições em cada lista, com 50 valores em cada campo, e todos os plugins de uma
análise podem somar 200 padrões de arquivo.

Uma definição que o RepoLens não consegue usar é reportada em stderr e fica de fora, e as
outras continuam valendo:

```
⚠ Ignored entry 2 of "tools" in the plugin tools/acme.json: "kind" is required
```

Quando dois plugins definem o mesmo `id`, vale o primeiro: a sua configuração do usuário vem
antes da do repositório.
