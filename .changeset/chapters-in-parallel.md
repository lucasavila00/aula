---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula check`, `timeline`, `preview`, `export` and `build` do the work on the chapters of the videos at the same time, on all the cores. Each chapter runs in one of several V8 isolates. An error that stops the engine in one video does not hide the findings of the other videos. `m.randomColor()` starts again for each chapter, so a chapter gets the same colours with and without the other chapters.
