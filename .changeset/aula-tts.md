---
"@beff/aula": minor
---

The engine component has the narrator's inference engine (`crates/aula-tts`): the WIT interface `tts`, with the resource `tts-model` (the aula-voice model loaded from its weight file, then `speak`, `durations` and `encode`, with the options voice, speed and durations). `@beff/aula/run` exports it as `tts`, after `loadEngine()`. The narrator uses it.
