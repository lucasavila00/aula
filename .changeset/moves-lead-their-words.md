---
"@beff/aula": patch
"@beff/aula-method": patch
"@beff/aula-cli": patch
---

A move can start a little before its words (a J-cut). The core `paragraph` row takes a lead in seconds: `paragraph(notes, check, { lead: 0.1 })`. Each move of the paragraph then starts that much before the first word of its `say`. The default is 0, so a project that does not give a lead does not change. A move never starts before the end of the move before it, before the card is docked or before the chapter start. Only the start moves: the length of the move, the word times, the narration and the subtitles stay the same, and a lead never adds a narration wait.

The `paragraph` of `@beff/aula-method` gives a lead of 0.1 seconds. Each chapter that uses it gets the lead with no change.

`aula preview` takes the still of a move at the last frame before the next move starts in the drawing, and `aula timeline` prints each `show` at its start.
