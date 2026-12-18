---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula check` makes each value one time per run: one project lexicon for the text, order and render passes; one text pass for each chapter; the voice of the root's language starts on one worker before the videos load, and the predicted cues run there; the cue times are kept in the `cues/` folder of the asset cache, for an install and for a checkout; a file at its place in the asset cache is not hashed again.
