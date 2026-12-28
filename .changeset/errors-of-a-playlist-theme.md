---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

An error of the theme of a playlist shows and counts one time in `aula check` and `aula build`, and its line names each video that was not checked. In `aula check --json` this error has the ids in `videos` in place of `video`. An unknown rule id in a theme shows at the file of the theme, not at the title of the video in `aula.json`. A wrong field of a theme names the file one time and gives its fix.
