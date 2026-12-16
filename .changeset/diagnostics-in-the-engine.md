---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine reads stacks and makes the diagnostic of a thrown error, with one `caused by:` line for each cause. It also probes pictures and clips, reads the shape of a lexicon and a `pronounce` reading, and builds the model and the texts of `aula check` and `aula timeline`. `endsSentence` of `@beff/aula` gives the engine's rule for the end of a sentence to the rules of a kit. A `pronounce` reading is read by the engine at its first use, and its error is at the line of the call. A heading or a title that ends with `…` or `."` no longer gets an extra period. A worker that crashes reports the engine's diagnostic of its error, with its place, to the page's error screen. The splash shows the download of the voice as a percent.
