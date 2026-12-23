---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A voice has one id, no matter who speaks it: `aula/george` and `phonon/zoey` are the same names in a browser, in `aula export` and on aula-cloud. A video with no `theme.narration` builds on aula-cloud, with the voice of aula. The Narrator dialog of a video on aula-cloud shows each voice one time.

`aula check` gives `voice-not-prepared` when `aula.json` sets `cloud` and a pre-narrator is not a voice that aula-cloud prepares. In the catalogue, a voice has `family` and `prepare`, and the types are `Family` and `FamilyPhonemes`.
