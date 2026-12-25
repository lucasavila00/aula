---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` gives a note about the sounds of a word only for the voices that the video names in `narrator` and `prebuiltVoices`. A video with only Phonon voices gets no `unknown` and no `unsure` note, and a video with only aula voices gets no note for a reading with no `say`. The texts of the notes name the aula voices.
