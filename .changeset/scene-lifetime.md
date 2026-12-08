---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine frees the memory of a chapter when the chapter ends. `renderChapter`, `readChapter` and `checkChapter` drop the chapter and free the objects that it made, also after an error. So `aula export` and `aula web` render many chapters in one process in the memory of one chapter. A chapter that uses an object of an earlier chapter gets a clear error: make the objects of a chapter in its rows function. In a chapter, the recording writes the layer of an object when the object leaves the stage, and frees its frames (#901).
