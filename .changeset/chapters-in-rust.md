---
"@beff/aula-cli": patch
---

The program does the work on the chapters of `aula check`, `timeline`, `preview`, `export` and `build` in Rust: the order of the steps, the narration script, the predicted times and the drawing of each chapter. JavaScript only runs the code of a chapter, one step at a time. A chapter loads in the isolate that needs it, and not in each one, so what its code writes with `console` when it loads is there fewer times.
