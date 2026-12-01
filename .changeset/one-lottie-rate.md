---
"@beff/aula": minor
"@beff/aula-cli": minor
---

A chapter is always drawn at 15 frames per second, the engine's one rate.

- `RenderOptions.fps` of `renderChapter` is removed. The `fps` parameter of the WIT `render` and `Options.fps` of the Rust engine are removed.
- The engine exports its rate: the WIT function `fps` and `aula_engine::chapter::FPS`. `FPS` of `@beff/aula/run` reads it. `aula_lottie::FPS` and the CLI's `LOTTIE_FPS` are removed.
- `preview` and `render` still choose the rate of the video.
