---
"@beff/aula": minor
---

The engine is a Rust WebAssembly component, in `@beff/aula`. It runs the same in Node and in the browser.

- It loads on its first use. An import of `@beff/aula` does no async work. Call `await loadEngine()` of `@beff/aula/run` before you call the engine directly, for example in a Vitest setup file.
- `@beff/aula/text` has the text functions: the narration script, the estimated narration, the timeline and `phonemize`. The text front end is misaki's British G2P, with eSpeak NG 1.52.0 for the words that misaki's dictionaries do not have. eSpeak NG is GPL-3.0-or-later: its license is in `dist/licenses/`.
- `tts` of `@beff/aula/run` is the narrator's inference engine (`crates/aula-tts`): the aula-voice model, loaded from its weight file, with `speak`, `durations` and `encode`.
- A chapter is drawn as a Lottie file at 15 frames per second.
- Errors and warnings are messages that say what is wrong and how to fix it, with a `file:line:col`, the source line, the kit frames and a hint. They have no codes. `@beff/aula/errors` has `AulaError` and the type `Either`.
