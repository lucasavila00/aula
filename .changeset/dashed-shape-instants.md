---
"@beff/aula": minor
"@beff/aula-method": patch
---

`p.screen` of the paragraph check is now `{ instants }`: one instant for each animation that changes the screen, with the texts and the dashed shapes on screen at its end. Each `Shown` has an `id` and its bounds at that instant. Two equal texts are two entries. The dashed-shape check of `@beff/aula-method` compares each dashed shape with the texts on screen at the same instant, at their bounds at that instant. A second "Smith's view" next to a dashed shape, or a text that a later move puts next to it, now counts.
