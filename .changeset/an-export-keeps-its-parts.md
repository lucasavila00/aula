---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula export` and `aula export-cloud` keep the video of each chapter and the sound of the file in the asset cache, in the folders `aula-render/` and `aula-sound/`.

**Before:** each export drew and encoded all the chapters. When a video had a clip, it then encoded all the pictures a second time to lay the clip over them.

**Now:** an export makes only the chapters that changed, with their clips in them, and the last step copies. The settings `cache.render` and `cache.sound` have the limits of the folders. In `aula-cloud.jsonc` they are required.
