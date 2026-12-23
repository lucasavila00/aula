---
"@beff/aula-cli": minor
"@beff/aula": minor
"@beff/aula-method": minor
---

Brazilian Portuguese narration reads its text with aula-voice's own neural G2P, in place of eSpeak NG. The first Portuguese run downloads its model file (about 6 MB). The phonemes of a Portuguese reading (`pronounce`, the video lexicon) use the symbols that `aula tokens --language pt-BR` shows now, and a reading with another symbol is an error. `aula check` gives a Portuguese video the note `unknown` for a word that the G2P does not know, and the note `unsure` for a word whose phonemes the G2P is not sure of, in place of the one note `missing-data`.
