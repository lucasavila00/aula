---
"@beff/aula": patch
"@beff/aula-cli": patch
---

Each entry (the CLI, a worker of its pool, the page, a Vitest setup) makes the engine one time, on its first use, and passes it in. The engine keeps no state of its own. `@beff/aula` exports no engine and no setter of it. `@beff/aula/vitest` gives the engine to a kit's tests.
