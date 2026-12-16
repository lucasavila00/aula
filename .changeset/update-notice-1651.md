---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The aula command says when aula is out of date. `check`, `timeline`, `preview`, `export`, `site` and `web` print one line on stderr while a newer `@beff/aula-cli` is on npm: `aula 0.33.0 is out of date: 0.35.0 is the latest. Update the three aula packages and read their changelogs.` The command asks the npm registry at most once a day, with no wait, and keeps the answer in `node_modules/.cache/aula/update.json`. When the three aula packages have different versions, each command stops with `version-mismatch` and the install hint. The aula-video skill and the new "Update aula" section of METHOD.md tell the agent how to update.
