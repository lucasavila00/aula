---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The engine mixes all the audio of a chapter: the speech and the music, with every fade and duck. `aula export` and the web app use the same mixer, so they give the same samples. The web app plays one audio for each chapter, and loads the stems of the music before the first play: the loading indicator says "Loading music…" while they load.
