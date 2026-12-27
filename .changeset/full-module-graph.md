---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` of the whole project, `aula build`, `aula build-cloud` and `aula export` read all the files that the project can reach before their first step. `aula build-cloud` takes the hash of each picture and each clip of a chapter from there, and reads no clip into memory for it. A chapter that shows a file which no import of the chapter, its video or its theme reaches is the new error `asset-not-imported`.
