---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A plain `aula build` saves what each chapter draws, with the time of each word and cue, and the page paints from these files. No code of a video, no engine and no MathJax runs in the browser. The browser only speaks each sentence, to the length that the build measured, in one worker with one copy of the voice, and mixes the music.

`aula build --prebuilt` is the same site with the final sound of each chapter in files. In the data of a page and in `aula-host.json`, `prebuilt` is now `saved`.

The player has no setting **Pauses**: the pauses are those of the theme.
