---
"@beff/aula": minor
"@beff/aula-method": minor
---

`aula check` warns when more than about eight labels are on screen (RULES.md, Pictures 11).

- `@beff/aula-method`: the check of `paragraph` counts the texts (`m.Text`) on screen at the end of each animation of a move. A text counts while its opacity is more than half. More than eight gives a warning at the move, for example `12 labels on screen (about 8 at most)`. It is a warning, not an error: the rule says "approximately", and the reviewer decides if a case is acceptable.
- `@beff/aula`: an instant of `CheckedParagraph.screen` has `place`, the line of the move whose animation ended there. Each `Shown` has `opacity`, from 0 to 1: the largest fill opacity of the letters of a text, or the largest stroke opacity of the dashes of a dashed shape.
