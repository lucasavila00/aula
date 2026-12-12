---
"@beff/aula": minor
"@beff/aula-cli": minor
---

`aula check` times the cues with aula-voice's duration predictor only (#1362): no Phonon, no frame transformers and no sound head run, and no sound is made, whatever the voice of the run. A check of a whole series is therefore fast, also with an empty cache. `aula timeline` and `aula preview` keep the clock of the sound, and `export`, `aula web` and `aula site` keep their narration. The predicted clock is close to the clock of the sound, so a timing finding of `check` near a limit can move by the difference.
