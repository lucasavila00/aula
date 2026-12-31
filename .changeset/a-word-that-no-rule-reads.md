---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

A word of the narration that no rule of aula reads is an error of `aula check`.

**Before:** a word such as `[sic]`, `Ca2+` or `24/7` gave a note (`unread`) or nothing, and the voice said only its letters and its numbers. The video spoke `I met [Dr. Lee] there.` as two sentences, with a pause in the name.

**Now:** `aula check` gives the error `say-unread` for each such word, at the line of its `say`, also in the title and the headings: `say: no rule of aula reads "[Dr."`. `aula speak --text` gives the same error. Write the words that the narrator says. For one word with no square bracket, `pronounce` with its sounds keeps it in the captions. The note `unread` is gone.
