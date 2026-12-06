---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Filter Kokoro reading symbols in the engine `phonemize` path before the string returns to JS. The narrator keeps one pass over a caller vocab instead of `Array.from` / `filter` / `join`. Phoneme strings for narration stay the same.
