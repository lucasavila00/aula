---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The engine loads on its first use, not at the import of `@beff/aula`: the import does no async work (no top-level await), so a module worker that imports it does not lose its first message. Call `await loadEngine()` of `@beff/aula/run` before you call the engine directly, for example in a Vitest setup file. The CLI and the web app load it before they run a project.
