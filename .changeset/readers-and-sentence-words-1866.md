---
"@beff/aula": minor
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` notes for a word that has a reading for one reader but none for the other now name the missing reading: `phonemes` when a word has no phonemes (a voice that reads phonemes says its `say`) or `text` when a word has no `say` (a voice that reads text says it as written). The note kind is `reader`. The engine names the readers of a word `phonemes` and `text`: `@beff/aula` exports the `Readers` type in place of `Providers`. The narration catalog gives the sentence limit as `sentenceWords` in place of `chunkWords`.
