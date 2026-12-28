---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula build`, `aula build-cloud` and `aula export` keep the drawing of each chapter in the asset cache, in the folder `aula-draw/`.

**Before:** each build ran the code of each chapter and drew it, also when nothing changed.

**Now:** a build draws only the chapters that changed: their files, the files that they import, the theme, or the times of their sentences. The warnings and the lines of `console.log` of a kept chapter show again. The setting `cache.draw` has the limits of the folder. In `aula-cloud.jsonc` it is required.
