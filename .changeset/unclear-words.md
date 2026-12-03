---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula check` prints a note for each word of the narration whose reading is not clear. A word is unknown when no dictionary has it, so eSpeak NG guesses its phonemes (`Lottie`, `Kolmogorov`, `rateFunc`). A word is ambiguous when the context decides its reading and aula's lexicon gives it one reading (`sin`, `cos`, `GB` alone, `*` alone, a time such as `3:00`). A note is one line with the reading that the narrator uses now, the number of uses and the place of the first use. It is not an error or a warning: the counts and the exit code do not change. A word that `pronounce` or the project lexicon decides has no note. `aula check --json` prints the counts, the findings and the notes as one JSON object. `unclearWords` of `@beff/aula/text` gives the words of one text.
