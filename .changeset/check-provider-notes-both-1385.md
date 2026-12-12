---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula check` gives the provider notes for the two providers in each run (#1385): a word with phonemes and no `say` gets a note for `phonon`, and a word with a reading only for `phonon` gets a note for `aula`, whatever the voice of the run. Before, only the provider of the voice of the run got its notes.
