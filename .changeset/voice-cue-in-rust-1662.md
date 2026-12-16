---
"@beff/aula-cli": patch
---

The engine speaks a cue of aula-voice in one call (#1662): the G2P of the language, the token batches, the model calls, the word starts and the pace run in Rust, in the engine. The word starts are samples now, with no millisecond grid, so the word times of a cue can move by up to one millisecond. `aula tokens` reads its batches from the same engine call. The weight file of aula-voice is written by the engine too.
