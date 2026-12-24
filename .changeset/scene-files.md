---
"@beff/aula": minor
"@beff/aula-cli": patch
---

The scene of a chapter has the hash of each picture that it shows, not the picture file. `renderScene`, `renderChapter` and `renderThumbnail` give `scene` as an object: `bytes` is the scene, and `pictures` has each picture file with its name, the SHA-256 of its bytes. The types are `SceneFile` and `ScenePicture`.

The rate of the chapter card is a built-in rate, so a scene has no table for it: each scene is up to 32 KB smaller.
