---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine no longer has a copy of the voice model (`tts-model`), which only the tests of aula used. The `aula` program runs the model in native code, and a page runs it in a WebAssembly file of its own.
