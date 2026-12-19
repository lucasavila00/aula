---
"@beff/aula-cli": minor
"@beff/aula-method": minor
"@beff/aula-cloud": minor
---

`aula.json` takes an optional `cloud` field, the URL of an aula-cloud install: `"cloud": "https://videos.example.com"`. With it, the CLI downloads the hosted files (the voice weights, the taggers) from `<cloud>/<sha256>/<name>`, not from `aula.lucasavila.com`, with the same SHA-256 check and cache, and the pages of `aula site` load them from there. The aula-cloud Worker serves the hosted files of R2 at `/<sha256>/<name>` on the app's origin (404 when R2 does not have one), and its build Container gets them from the app too. `hosted` of `aula-player.json` lists every hosted file of each language (aula-voice, the tagger, the voices and the music stems), so `aula-cloud deploy` copies all of them into R2, in one bulk put. The `remote` tool tells Claude to set `cloud` in `aula.json`. So behind a firewall, only the domain of the install must be allowed.
