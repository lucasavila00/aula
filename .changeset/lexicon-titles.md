---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The project lexicon (`defineProject({ lexicon })`) now applies to the title of the project and to the heading of each chapter, as it applies to each `say`. Before, the narrator read a word of the lexicon in one way in a `say` and in another way in a heading. The title card and the chapter cards show the written words, and the word times stay on the written words. `narrationScript` of `@beff/aula/text` now takes the project (or `{ title, lexicon }`) in place of the title: `narrationScript(project, texts)`.
