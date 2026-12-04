---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula preview` and `aula timeline` with chapter names now time only the requested chapters instead of every chapter of the project, hold the heavy lock across the narrator clock and the frame draws in `preview`, and write model cache files through unique temporary folders so parallel animators do not fail when another chapter does not load or when the model cache initializes concurrently (issue #581). `aula check` reports an empty or unpronounceable title, heading or paragraph at its source line, narration errors name the cue text and chapter instead of `"the model gave no phoneme timings"`, and a module import error in another chapter says `stopped by an error in <chapter>: …`.
