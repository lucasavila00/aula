---
"@beff/lonim": minor
"@beff/lonim-cli": minor
---

The renderer is WebAssembly inside `@beff/lonim-cli` (velato on vello_cpu, with SIMD), so the CLI runs on each platform that has Node. The per-platform packages `@beff/lonim-render-*` are gone. Node writes the frames to `ffmpeg`. The heavy lock and the project locks are in Node (`node:sqlite`), and the narration script no longer takes the heavy lock itself: the CLI holds it.
