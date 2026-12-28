---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A command stops only for an error in a part of the project that it uses. `aula draw`, and a command on another video or chapter, now work when `aula.json` names a chapter, a thumbnail or a theme that is not there yet. A missing `linkId` stops only `check` and `export` of the whole video, and `build`. When the theme of one video does not load, `aula check` and `aula build` now also give the findings of the other videos, and the last line of `aula check` names the first video with an error.
