---
"@beff/aula-player": minor
"@beff/aula-cloud": minor
"@beff/aula-cli": minor
---

New package `@beff/aula-player`: the web player of each version of aula, as a page template with no video in it, and `aula-player.json` (`{ "format": 1, "aula": "<version>" }`). New package `@beff/aula-cloud`: `npx @beff/aula-cloud init <folder>` writes a Cloudflare Wrangler project that serves every published player at `/players/<version>/`. `aula site` and `aula web` write each page with the same function as a host of players.
