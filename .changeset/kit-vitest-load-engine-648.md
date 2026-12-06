---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Export `loadEngine` and ship `@beff/aula/vitest` (a Vitest `setupFiles` entry that awaits it) so kit tests can construct Mobjects. Kits.md documents the setup, why it is needed (async wasm load, sync Mobject constructors, no teardown), and the manual `loadEngine` fallback. Paragraph-check tests still use `aula check --json` (the CLI loads the engine).
