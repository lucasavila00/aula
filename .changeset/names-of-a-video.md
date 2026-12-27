---
"@beff/aula-cli": patch
---

The code of a video no longer gets `setTimeout`, `clearTimeout`, `queueMicrotask`, `TextEncoder`, `TextDecoder` and `URL`, which only aula uses, or the names of JavaScript that are newer than ES2024, such as `Iterator` and `Temporal`. It has the names of the language (ES2024) and `console`.
