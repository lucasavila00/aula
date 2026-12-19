---
"@beff/aula-cloud": minor
---

aula-cloud keeps the source of each repository in git: one Cloudflare Artifacts repository for each, at `<APP_URL>/git/<repository>.git`. The new MCP tools `list`, `remote` and `publish` give the repositories and their branches, a git URL with a write token of one hour, and a fast-forward of `main`. A push that names `main` is refused. The Worker is now built TypeScript: `init` copies the built Worker and the project files, and the project depends only on Wrangler and the players.
