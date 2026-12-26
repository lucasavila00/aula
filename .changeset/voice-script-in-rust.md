---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The `aula` program reads the text of a video in native code: it makes the narration script from the written title, headings and `say` items. The engine has no G2P, so `@beff/aula` no longer exports `checkTitle` and `titlePlace`. `checkLexicon` gives only the entries with a wrong shape, and `videoText` gives the written text for the program.
