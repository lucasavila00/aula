# ADR 29: An install of aula-cloud is a Wrangler project with the config of the release

## Decision

`@beff/aula-cloud` is the Worker of aula-cloud, its web app, the Dockerfile of its builds and the Wrangler config of the release (`wrangler.base.jsonc`). It has one command, `aula-cloud wrangler`.

An install is a small project of the company: `package.json` and `aula-cloud.jsonc`, with the settings that the company chooses. The deploy is two steps: `npx aula-cloud wrangler` writes `.aula-cloud/wrangler.jsonc` (the config of the release, with the routes, the vars and the rate limits of the settings) and points Wrangler at it with `.wrangler/deploy/config.json`. Then `npx wrangler deploy` deploys it. The `example/` folder of the package is that project.

| Part | How it gets to Cloudflare |
| --- | --- |
| The Worker and its classes | `main` of the generated config is the Worker in `node_modules`. Wrangler bundles it. |
| The image of the Container, the web app | The generated config names their paths in `node_modules`. |
| R2, D1, KV, the custom domains | Bindings with no name and no ID, and `routes`: the first deploy makes them. |
| The tables of D1 | The Worker makes them on first use. |
| The players and the hosted files | The Worker gets them the first time it needs them. |
| The settings | `aula-cloud.jsonc`, which becomes `vars`, and secrets that Cloudflare keeps. |

## Why

Wrangler already installs a Worker, its bindings and its domains, and each Cloudflare developer and each CI knows it. So Wrangler does the deploy, and the company can read the generated config. A copy of the config in each install drifts from the release: a new binding needs a manual edit in each install. With the config in the package, an upgrade is a version bump. The command does only one thing: it merges the settings into the config of the release.
