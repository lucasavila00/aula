---
"@beff/aula-cli": patch
---

`aula check`, `aula timeline`, `aula preview`, `aula export` and `aula tokens --video` load the root from its bundle, as `aula site` and `aula web` do. The bundle is built one time for each command, and diagnostics name the source files and lines through its source map. A theme package is resolved by the bundler; a missing theme is a `bad-entry` diagnostic of `aula.json`. The module loader of Node and its hooks are gone.
