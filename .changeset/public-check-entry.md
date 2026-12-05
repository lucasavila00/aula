---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Publish only the authoring API. `@beff/aula` has one entry, `.`: `m`, `defineProject`, `defineChapter`, `paragraph`, `say`, `show`, `pronounce`, `embed`, and the types of their arguments. Remove `./run`, `./text` and `./errors`. `@beff/aula-method` exports only `paragraph` and its argument types.

Delete any engine setup file (`loadEngine` / `initG2p` / `loadTex`). Kit tests use `aula check --json`. The CLI inlines the engine so it no longer depends on the project's `@beff/aula` version. Test a lexicon reading with `aula check --json` (its notes), not `phonemize`.
