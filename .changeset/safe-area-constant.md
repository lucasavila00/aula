---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula check` of one chapter uses about 30 ms less processor time: the safe area of the frame is a constant. Before, each chapter computed it again. The safe area does not change.
