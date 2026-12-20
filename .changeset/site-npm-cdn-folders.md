---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula site <out>` writes each kind of file into its own folder. The player goes into `aula-npm/`. CDN copies go into `aula-cdn/<key>` only with `--copy-cdn`. User content stays in every other path.

`aula web` serves the CDN files at `aula-cdn/<key>`. With `--json-metadata`, `player.files` lists the `aula-npm/` paths.
