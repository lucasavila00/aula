---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A sentence can have more than 22 words. The only limit of a sentence is 250 sounds and marks: about 46 usual words in English, 42 in Portuguese and 40 in Spanish.

- The error `sentence-too-long` gives the number of sounds and the number of words of the sentence. Each voice has the same limit, and `aula check` finds the error with no voice.
- A sentence that is too large for the model that finds the sounds gives this error too, with its line, and no longer the wrong error `paragraph-no-spoken`. The code `g2p-read-error` is gone.
- `aula speak --text` does not ask a speech server for a sentence that is too long. So it costs no money.
