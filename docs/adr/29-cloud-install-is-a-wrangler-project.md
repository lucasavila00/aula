# ADR 29: An install of aula-cloud is a Wrangler project with the config of the release

## Decision

`@beff/aula-cloud` is the Worker of aula-cloud, its web app, the Dockerfile of its builds and the Wrangler config of the release (`wrangler.base.jsonc`). It has one command, `aula-cloud wrangler`.

An install is a small project of the company: `package.json` and `aula-cloud.jsonc`, with the settings that the company chooses. `npx aula-cloud wrangler` writes `.aula-cloud/wrangler.jsonc` (the config of the release, with the routes, the vars and the rate limits of the settings) and points Wrangler at it with `.wrangler/deploy/config.json`. The `example/` folder of the package is that project.

`wrangler deploy` creates the resources. The server code does not create resources or tables. `wrangler d1 migrations apply` creates and changes the tables, and nothing else changes them. [ADR 42](42-cloud-forward-migrations.md) gives the order of the two commands.

| Part | How it gets to Cloudflare |
| --- | --- |
| The Worker and its classes | `main` of the generated config is the Worker in `node_modules`. Wrangler bundles it. |
| The image of the Container, the web app | The generated config names their paths in `node_modules`. |
| R2, D1, KV, the custom domains | Bindings with no name and no ID, and `routes`: the first deploy makes them. |
| The tables of D1 | `wrangler d1 migrations apply` makes them from the migration files of the package. |
| The players and the hosted files | The Worker gets them the first time it needs them. |
| The settings | `aula-cloud.jsonc`, which becomes `vars`, and secrets that Cloudflare keeps. |

## Why

The release owns the bindings that its Worker needs. Keeping the template in the package prevents each install from maintaining its own copy. Operators can inspect the generated configuration before deploying it with Wrangler. See the [installation instructions](../../packages/aula-cloud/README.md).
