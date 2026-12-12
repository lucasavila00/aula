---
"@beff/aula": minor
"@beff/aula-cli": minor
---

`aula check`, `aula timeline` and `aula preview` time the narration only with the durations of aula-voice (#1384), as `aula check` already did (#1362): they make no audio, run no Phonon and do not read the narrator of the theme, so their result no longer changes with the voice of a run. `--voice` is removed from `check`, `timeline` and `preview`; only `aula export` keeps `--voice`, the narrator of the theme and the clock of the audio. The predicted clock is close to the clock of the sound (the largest cue-length difference over the paragraphs of `projects/` is 0.39 s), so a timing finding near a limit can move by the difference.
