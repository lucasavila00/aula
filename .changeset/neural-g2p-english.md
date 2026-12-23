---
"@beff/aula-cli": minor
"@beff/aula": minor
"@beff/aula-method": minor
---

English narration reads its text with aula-voice's own neural G2P, in place of misaki. The first English run downloads its model file (about 5.5 MB). The phonemes of a reading (`pronounce`, the video lexicon) use the symbols that `aula tokens` shows now: `eɪ`, `aɪ`, `əʊ`, `aʊ`, `ɔɪ`, `æ` and `ə` in place of `A`, `I`, `Q`, `W`, `Y`, `a` and `ᵊ`. A reading with another symbol is an error. Greek letters and more symbols of mathematics are said as words by every English voice. `aula check` has no `unknown` note for English words, and the error `limit-narration-text` is gone. The type `NarrationCatalog` has `textModels`, the files of the G2P.
