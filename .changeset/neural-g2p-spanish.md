---
"@beff/aula-cli": minor
"@beff/aula": minor
"@beff/aula-method": minor
---

Spanish narration reads its text with aula-voice's own neural G2P, and eSpeak NG is not in aula now. The first Spanish run downloads its model file (about 6 MB). The phonemes of a Spanish reading (`pronounce`, the video lexicon) use the symbols that `aula tokens --language es` shows now, and a reading with another symbol is an error. `aula check` gives a Spanish video the note `unknown` for a word that the G2P does not know, and the note `unsure` for a word whose phonemes the G2P is not sure of. The note `missing-data` does not exist now. The license of `@beff/aula-cli` is MIT, because the GPL code of eSpeak NG is gone.
