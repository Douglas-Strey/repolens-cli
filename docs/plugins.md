# Plugins

**English** | [Português (Brasil)](pt-BR/plugins.md)

A plugin teaches RepoLens to recognize technologies it doesn't know: your company's
framework, an internal linter, a private Docker image that runs PostgreSQL. It is a JSON
file with names and file patterns, the same kind of data RepoLens uses for its built-in
detections.

**A plugin is data, never code.** RepoLens reads it, checks it and looks its names up;
nothing in it runs. That is what keeps scanning a repository you don't trust safe, even
when the repository brings its own plugin.

If the technology is public, please [add it to RepoLens](creating-a-detector.md) instead,
so everyone gets it. It is usually the same few lines.

## Use a plugin

Name the file in a [configuration file](configuration.md), with a path relative to it:

```json
{ "plugins": ["tools/repolens-plugin.json"] }
```

`repolens config` lists the plugins that apply and what each one adds.

To share a plugin between repositories, publish the JSON file in an npm package and name
its path:

```json
{ "plugins": ["node_modules/@acme/repolens-plugin/plugin.json"] }
```

RepoLens doesn't install or download plugins. The file has to be there when it scans; if it
isn't, a warning says so and the scan goes on without it.

## Write a plugin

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

The `$schema` line gives you completion and validation in your editor. `name` is required;
every list is optional.

### `frameworks`

| Field | |
| --- | --- |
| `id`, `name` | Required. A stable id (lowercase letters, digits, `.`, `_`, `-`) and the name to show. |
| `category` | Required: `frontend`, `backend`, `fullstack`, `mobile`, `desktop`, `static-site` or `library`. |
| `dependencies` | npm packages, or Go modules with `"ecosystem": "go"`. Any of them identifies the framework. |
| `configs` | Config files, relative to a package directory. |

At least one of `dependencies` and `configs` is needed. Version, packages, confidence and
evidence work as they do for built-in frameworks.

### `tools`

| Field | |
| --- | --- |
| `id`, `name` | Required, as above. |
| `kind` | Required: `test`, `e2e`, `linter`, `formatter`, `typechecker`, `git-hooks`, `build`, `bundler`, `compiler`, `task-runner` or `other`. It decides the section the tool appears in. |
| `dependencies` | npm packages or Go modules. |
| `pythonPackages` | Python distributions. |
| `configs` | Config files, relative to a package directory. |
| `packageJsonFields` | Top-level `package.json` keys that configure the tool. |

At least one of the last four is needed.

### `images`

What a Docker Compose service runs, by its image.

| Field | |
| --- | --- |
| `id` | Required. A technology RepoLens knows (`postgresql`, `mysql`, `redis`, `rabbitmq`, …), or a new one. |
| `images` | Required. Image names without a tag. A name without `/` matches the last part of any image. |
| `name`, `kind` | Required for a new technology. `kind` is `database`, `cache`, `queue`, `storage`, `search`, `mail`, `proxy`, `observability`, `app` or `other`. |

With a known `id`, your image is treated like the official one: a service running
`registry.acme.dev/platform/pg` counts as PostgreSQL in the databases section and in
[`repolens graph`](cli.md#repolens-graph).

### `configFiles`

Files to list among the project's configuration files: a `pattern`, a `category`
(`package`, `workspace`, `runtime`, `typescript`, `framework`, `build`, `test`, `lint`,
`format`, `docker`, `ci`, `environment`, `git`, `editor`, `deploy`, `database` or `other`)
and a short `description`.

### File patterns

`configs` and `pattern` are relative to the root and to every package directory. The
directory part is literal; the file name may use `*`, `?` and `{a,b}`: `acme.config.*`,
`.acme/deploy.{json,yaml}`.

## What a plugin can't do

- **Replace a built-in detection.** An `id` or an image RepoLens already knows is ignored
  with a warning.
- **Hide a problem.** Plugins don't touch the doctor's checks.
- **Add routes, ORMs, database drivers, output sections or doctor checks.** Those are
  contributions to RepoLens itself ([creating a detector](creating-a-detector.md)).
- **Read outside the repository.** A repository's own configuration can only name plugins
  inside it. Your user config and a `--config` file can name any file.

## Limits

A configuration file can name 20 plugins, each up to 256 KB. A plugin can have 100
definitions in each list, with 50 values in each field, and all the plugins of a scan can
add 200 file patterns.

A definition RepoLens can't use is reported on stderr and left out, and the others still
apply:

```
⚠ Ignored entry 2 of "tools" in the plugin tools/acme.json: "kind" is required
```

When two plugins define the same `id`, the first one wins: your user config comes before
the repository's.
