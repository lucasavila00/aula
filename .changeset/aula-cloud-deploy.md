---
"@beff/aula-cloud": minor
---

A company now keeps only one line of `@beff/aula-cloud` in its `package.json` and a `.env`. `aula-cloud init <folder> --language <tag>` writes only `package.json`, `.env` and `.gitignore`. `npx aula-cloud deploy` checks the settings, writes the Wrangler project into `.aula-cloud/`, copies the hosted files into R2, applies the D1 migrations and deploys. The first deploy and each upgrade are the same command. `deploy --dry-run` prints what `deploy` would do and the diff of `wrangler.jsonc`, and changes nothing on Cloudflare. `npx aula-cloud dev` runs the app on this machine. A setting with no value stops each command with the line to add to `.env`. `@beff/aula-cloud` depends on Wrangler and on every released player, so the project has no player lines, `npm run dev` or `npm run deploy` now.
