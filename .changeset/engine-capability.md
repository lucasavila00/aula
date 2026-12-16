---
"@beff/aula": patch
"@beff/aula-cli": patch
---

Each entry (the CLI, a worker of its pool, the page, a Vitest setup) makes the engine one time, on its first use, and passes it in. The engine keeps no state of its own. `@beff/aula` keeps the engine of the runs of video code: `runEngine()` gives it, and `@beff/aula/vitest` sets it for a kit's tests.
