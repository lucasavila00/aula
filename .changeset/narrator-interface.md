---
"@beff/aula-cli": patch
---

The narration code has one narrator interface, `Narrator` of `@beff/aula-narration`: `id`, `speak`, `time` and `onStatus`. Kokoro v1.0 is one narrator with four backends (ONNX Runtime on the CPU, MLX, WebGPU and the narration API of `aula web`). The backends share the phonemizer, the batching, the pauses and the word times.

- The CLI and the web app use the interface. The narration does not change.
- The page keys the stored speech of a cue on its text, its speed and the narrator's `id` (the model, its revision, the voice and the backend). The speech that the page kept before this change is not used again: the page narrates each cue again one time.
