---
"@beff/aula": minor
"@beff/aula-cli": patch
---

The packages are split by area (#1531). `@beff/aula` has the sources of the authoring API, and two entries: `.` and `./node`. `./node` has the Vite plugin of the imported files (`aulaFiles`), which was `@beff/aula/vite`. `@beff/aula/vitest` is gone: a kit's Vitest setup file awaits `loadEngine()` of `@beff/aula` itself. `@beff/aula` also exports the chapter runs (`readChapter`, `checkChapter`, `renderChapter`, …), which the `aula` command uses.
