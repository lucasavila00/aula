---
"@beff/aula": minor
---

The engine component has the narrator's inference engine (`crates/aula-tts`): the WIT interface `tts`, with the resource `tts-model` (a model loaded from its weight file, then `speak`, `durations` and `encode`). `@beff/aula/run` exports it as `tts`, after `loadEngine()`. Nothing uses it yet.
