---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The `aula` program reads the text of a video in native code: it makes the narration script from the written title, headings and `say` items. The engine has no G2P, so `@beff/aula` no longer exports `checkTitle` and `titlePlace`, and `checkLexicon` gives only the entries with a wrong shape. When the download of the G2P fails, `aula check` gives the error with the findings of the video, on stdout.
