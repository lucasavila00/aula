---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A `$` in a text of the narration is a part of a price, or the error says what to write. `aula speak --text` has the errors and the warnings of a heading.

| The author writes | Before | Now |
| --- | --- | --- |
| "$.50 for a share, and $.75 for a bond" | The error `say-latex`, for LaTeX that is not there | `say-unclear` for "$.50" and for "$.75": write a price as words, for example "50 cents" |
| `$P_t$` in a `say` | `say-latex` | `say-unclear`: write the words that the voice says, and draw the formula with `m.MathTex` |
| `aula speak --text "Lee llegó tarde."` | Spoken, with no message | The same warning `sound-unclear` as `aula check`, and spoken |
| `aula speak --text` with two unclear parts | The error of the first one, with no sounds | The error of each one, with the sounds to copy |
