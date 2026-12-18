---
"@beff/aula-cli": patch
---

`aula.json` is read and checked by the engine: its five fields, the language tag and the voice ids of `bundle.voices` are checked in Rust, with the same `bad-aula-json` and `bad-entry` messages. TypeScript keeps the file read, the resolution of a theme package and the paths.
