---
"@beff/aula-cloud": minor
---

`@beff/aula-cloud` is now a library, with no command. The commands `aula-cloud init`, `deploy` and `dev`, and the `.aula-cloud/` folder, are removed. An install is a small Wrangler project that imports the Worker of the package: copy the files of `example/` of the package, set `routes` and `vars` in its `wrangler.jsonc`, and run `npx wrangler deploy --secrets-file .env` one time. Each later deploy is `npx wrangler deploy`. The first deploy makes the R2 bucket, the D1 database, the KV namespace and the two custom domains. The Worker makes the tables of D1 on first use, and gets the players and the hosted files the first time it needs them. A build has a new step `player`, after `npm ci`. An install of an older release cannot upgrade: delete it and deploy it again. OPERATING.md has the steps.
