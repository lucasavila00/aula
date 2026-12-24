---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

`aula check` records the scene of each chapter and measures it after gzip. A scene of more than 1 MB is the error `limit-scene`.

The new rule `heavy-object` of the method warns before that, when the objects that one line shows take more than 250 KB of the scene. Both say what takes the most bytes, and how to fix it.

A rule can read the size: `TimedChapter` has `scene`.
