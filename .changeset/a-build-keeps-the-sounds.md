---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula build --prebuilt`, `aula build-cloud` and `aula export` keep the final sound of each chapter in the asset cache, in the folder `aula-mix/`.

**Before:** each of these commands mixed the speech of each chapter with its music and encoded the sound, also when nothing changed.

**Now:** they make the sound of a chapter again only when its speech, its times, its music or its place in the video changes. The setting `cache.mix` has the limits of the folder. In `aula-cloud.jsonc` it is required.
