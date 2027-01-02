---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The step that writes a text as words and the model that reads its sounds use one function for a letter and its mark. The voices of aula use one function for the logarithm of one number.

| What | Before | Now |
| --- | --- | --- |
| A word that aula does not know, with `š` as two characters (`s` and U+030C) | No warning `sound-unclear`, because the model did not join these two characters | The warning `sound-unclear` |
| The logarithm of a number in the voices of aula | Two functions, with a different last bit for some numbers | `libm::logf`. The lengths of five measured sentences are the same, and their samples change a little |
