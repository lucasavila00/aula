---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The `title` of `defineProject` and the `heading` of `defineChapter` take a plain string or a `say`, so a word there can have `pronounce` (#499). A plain string is the usual form. The cards show the written text, and the narrator speaks the reading. `aula check` gives the errors of a `pronounce` of the title or of a heading at the line of its `say`. `say` returns the new type `SayRow`, and `checkTitle` gives the problems of the title. The method skill says when to use a `say` in a title or a heading.
