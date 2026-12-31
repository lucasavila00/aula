---
"@beff/aula": patch
"@beff/aula-method": patch
"@beff/aula-cli": patch
---

`aula check` names the sentence that has no words, at its own line.

**Before:** a paragraph with the sentence "…", for example `Wait. … Then it falls.`, gave `cue-no-spoken` with the text of the whole paragraph, at its first line. In a title the error had no file and no line. `aula speak` said that "…" has no sound, but not where it is.

**Now:** `aula check` and `aula speak` give `sentence-no-spoken` with only that sentence, at the line of its `say`. This one error replaces `title-no-spoken`, `heading-no-spoken`, `paragraph-no-spoken` and `cue-no-spoken`.
