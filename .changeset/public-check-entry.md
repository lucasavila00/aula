---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Remove `@beff/aula/run`. Import chapter checks from `@beff/aula/check`, add `await`, and delete any engine setup file (`loadEngine` / `initG2p`). The CLI inlines the engine so it no longer depends on the project's `@beff/aula` version.
