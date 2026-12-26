---
"@beff/aula-cli": patch
---

`aula check` of one chapter uses about 70 ms less processor time, and `aula draw` about 50 ms less: V8 reads the JavaScript of `aula` in the memory of the program, and does not copy it for each chapter.
