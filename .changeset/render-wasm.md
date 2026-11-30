---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The renderer is WebAssembly inside `@beff/aula-cli` (velato on vello_cpu, with SIMD), so the CLI runs on each platform that has Node. The per-platform packages `@beff/aula-render-*` are gone. Node writes the frames to `ffmpeg`. The heavy lock and the project locks are in Node (`node:sqlite`), and the narration script no longer takes the heavy lock itself: the CLI holds it.
