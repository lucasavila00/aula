---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

`aula check` records the scene of each chapter and measures it after gzip. A scene of more than 1 MB is the error `limit-scene`.

Two new rules of the method warn before that: `heavy-object`, when the objects that one line shows take more than 250 KB of the scene, and `picture-heavy`, when a picture file has more than 1 MB. `limit-scene` and `heavy-object` say what takes the most bytes, and how to fix it.

A rule can read the size: `TimedChapter` has `scene`, and `PictureFact` has `bytes`.
