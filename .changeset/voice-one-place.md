---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The narration has one rule for a letter and its mark, and one logarithm.

| What | Before | Now |
| --- | --- | --- |
| A word with a letter and its mark as two characters, for example `s` and U+030C (`š`), that aula does not know | No warning `sound-unclear` | The warning `sound-unclear` |
| A word of `theme.narration.lexicon` whose letter and mark are one character in the key and two in the text, or the reverse | The reading of the lexicon was not used | The reading of the lexicon is used |
| The logarithm of the voices of aula | Two functions, with a different last bit for some numbers | `libm::logf`. The lengths of five measured sentences are the same, and their samples change a little |
