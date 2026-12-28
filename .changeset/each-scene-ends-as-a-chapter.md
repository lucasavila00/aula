---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`limit-scene` is an error for each scene over 1 MB after gzip: also for a thumbnail, at its `AulaThumbnail` call, and for `aula draw`. `shuffle` gives the same order in each thumbnail, so two videos with the same thumbnail share one file. `renderScene` takes the fonts and the ink of `project`, and throws an error for a scene over the limit. `walkChapter` and the option `drawOnly` of `renderChapter` are gone.
