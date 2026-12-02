---
"@beff/aula": minor
"@beff/aula-cli": minor
---

`aula check <folder> [<chapter> ...]` runs every check that draws no frames. It needs no narration. Errors make the exit code 1. Warnings do not change it.

- The text rules of the engine: for example, a `show` must come after the first `say` of its paragraph.
- The picture checks of the engine, after each play: text that overlaps text, an arrow that crosses text, text that is too small or out of the frame, a text that leaves too soon, and two animations of one play that change the same object.
- The paragraph checks of the kit run one time, with what was on screen at each instant (`p.screen`). A check can ask if a path is a file (`chapter.exists`).
- A chapter that does not load is an error of that chapter. `check` still checks the other chapters.
- With chapter names, `check` prints only the findings of those chapters, and one line with the count of the others.
