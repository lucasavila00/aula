---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The word times use word numbers, not character places. The engine gives the narrator the words of each cue, and the narrator gives the start of each word. A move now starts on the first word of its `say` also after an emoji or a maths letter such as `𝑥` (#488). A `pronounce` word keeps its time on the written word in all cases. `aula check` gives an error at a `say` whose text has misaki's inline form `[word](/phonemes/)`, because the narrator would read it as phonemes (#492): use `pronounce` to give a word a reading. In `@beff/aula/text`, a script cue has `words` in place of `spoken`, a speech gives `starts` in place of words with places, a narration word has no `char`, and `words(text)` gives the words of a text.
