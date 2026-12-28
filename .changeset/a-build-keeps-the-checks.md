---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula check` of the whole project, `aula build`, `aula build-cloud` and `aula export` keep the check of each chapter in the asset cache, in the folder `aula-check/`. A build and an export also keep the texts of the slides, in `aula-draw/`.

**Before:** each of these commands ran the code of each chapter to read its text, to order its cues and to find its timeline, also when nothing changed.

**Now:** the code of a chapter runs again only when its files, the files that it imports, the theme or the times of its sentences change. The warnings and the lines of `console.log` of a kept chapter show again. `aula check` of a chapter or with `--video` keeps nothing. The setting `cache.check` has the limits of the folder. In `aula-cloud.jsonc` it is required.
