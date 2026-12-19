---
"@beff/aula-cloud": minor
---

The release writes the Wrangler config of an install. An install now keeps only `aula-cloud.jsonc` (the app and media URLs, the issuer, the client ID, the language, the visibility and, optionally, traces), `package.json`, `.env.example` and the deploy workflow: no `wrangler.jsonc` and no `src/`. `npx aula-cloud wrangler` writes `.aula-cloud/wrangler.jsonc` from the config of the release and `aula-cloud.jsonc`, and points Wrangler at it, so `npx wrangler deploy`, `wrangler dev` and `wrangler secret put` read it. An upgrade is a version bump. With `"traces": true` in `aula-cloud.jsonc`, the config turns on Workers traces: each request shows the time of each binding call and subrequest (#2087). The default is off. To move an install: write `aula-cloud.jsonc` from the `routes` and `vars` of its `wrangler.jsonc`, delete `wrangler.jsonc` and `src/`, and add `npx aula-cloud wrangler` before `npx wrangler deploy` in the deploy workflow.
