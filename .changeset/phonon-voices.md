---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The 25 English voices of Phonon 31M (`phonon/<name>`, for example `phonon/maeve`) narrate next to aula-voice (#934).

- `defineProject({ recommendedNarrator: "phonon/maeve" })` gives the voice of a run that gives none. `--voice` of `check`, `preview`, `script`, `timeline` and `export`, and the voice setting of the player ("Use recommended", "Force <voice>"), choose the voice of the run.
- The player runs Phonon on a cross-origin isolated page, and loads it when it is needed, with a loading indicator and "Cancel". The first cue of a Phonon voice runs on Phonon's thread build. The build tag names the voice that plays.
- A sentence of a `say` has at most 22 words: a longer one is the error `sentence-too-long` of `aula check`.
- Phonon gives no word times: aula-voice gives them, through a time warp of the two sounds.
