---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narration reads these texts correctly, with each voice:

- A word before "!" or "…" keeps its lexicon entry, its number and its unit: "3.5 GB!" is "three point five gigabytes!". "n!" is "n factorial".
- A number ends its sentence, also before a small letter: "… at 9.5%. npm holds …" is two sentences, with a pause.

The errors `lexicon-symbols` and `pronounce-symbols` now find a part of an English symbol, for example an `a` that is not in `aɪ` or `aʊ`. Write the phonemes as `aula tokens` shows them. A key of the lexicon cannot end with "!" or "…": write the key with no mark.

`aula tokens --video <id> <chapter>` gives the phonemes of each `say` of a chapter, with each `pronounce` and the video lexicon.
