---
"@beff/aula-cloud": minor
---

Migration files make the tables of the D1 database. The Worker does not make them. Each deploy has a new command: `npx wrangler d1 migrations apply DB --remote --config .aula-cloud/wrangler.jsonc`. On the first deploy, run it after `npx wrangler deploy`. On each later deploy, run it before `npx wrangler deploy`. Add the command to your `deploy.yml`, as in `example/`. An install of an older release needs a reset: delete it and deploy it again.
