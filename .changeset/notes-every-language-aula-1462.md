---
"@beff/aula": patch
---

The notes data is no longer English-only (#1462): a pt-BR or es-419 cue gets its cue phonemes from its own pipe (the whole cue and each word alone, through `phonemizePtBr`/`phonemizeEs`), and `unclearWords`/`unclearWordsFrom` take the same path in every language. The ambiguous list remains English data and reads English only; a localized pipe has no dictionary for a word to miss, because eSpeak NG reads each word by its rules. English readings and notes are unchanged.
