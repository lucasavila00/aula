---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A sentence with more than 250 phonemes is the error `sentence-too-long` of `aula check`, at the line of its `say`. Before, aula cut the sentence into two parts with no message, and the intonation could change in the middle. Write the sentence as two sentences. `aula tokens` also does not cut a text: it gives the whole text in one batch.
