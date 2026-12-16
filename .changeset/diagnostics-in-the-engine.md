---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine reads stacks and makes the diagnostic of a thrown error, with one `caused by:` line for each cause. It also probes pictures and clips, reads the shape of a lexicon and a `pronounce` reading, and builds the model and the texts of `aula check` and `aula timeline`. `m.endsSentence` gives the engine's rule for the end of a sentence. A heading or a title that ends with `…` or `."` no longer gets an extra period.
