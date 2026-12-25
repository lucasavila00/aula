---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula build` draws each chapter one time for its check, and does not draw it again to find formulas. A video with many moving objects and no formula builds faster. An error in a thumbnail now stops a plain `aula build`, with its file and line. `drewFormula` and `VideoPart` are not in `@beff/aula` now.
