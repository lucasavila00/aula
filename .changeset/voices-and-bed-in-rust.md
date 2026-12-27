---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The `aula` program checks the voices of a video itself, so `@beff/aula` no longer exports `checkNarrator`: `aula check` gives the same errors. The error `voice-unknown` has one text. The playlist hook of a rule gets no music for a video that did not load.
