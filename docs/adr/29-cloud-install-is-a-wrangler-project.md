# ADR 29: An install of aula-cloud is a Wrangler project that imports the library

## Decision

`@beff/aula-cloud` is a library: the Worker of aula-cloud, its web app and the Dockerfile of its builds. aula ships no installer command, and no step runs before the deploy.

An install is a small Wrangler project of the company: `package.json`, a `src/index.js` of two lines that exports the Worker of the package, and a `wrangler.jsonc`. `npx wrangler deploy` is the only deploy step, the first one too. The `example/` folder of the package is that project.

| Part | How it gets to Cloudflare |
| --- | --- |
| The Worker and its classes | `export *` of the package. Wrangler bundles it from `node_modules`. |
| The image of the Container, the web app | `wrangler.jsonc` names their paths in `node_modules`. |
| R2, D1, KV, the custom domains | Bindings with no name and no ID, and `routes`: the first deploy makes them. |
| The tables of D1 | The Worker makes them on first use. |
| The players and the hosted files | The Worker gets them the first time it needs them. |
| The settings | `vars` of `wrangler.jsonc`, and secrets that Cloudflare keeps. |

## Why

Wrangler already installs a Worker, its bindings and its domains. A command of ours in front of it hides what it does, and the company cannot read or change the project. A Wrangler project is the shape that each Cloudflare developer and each CI knows, and npm gives it the versions.
