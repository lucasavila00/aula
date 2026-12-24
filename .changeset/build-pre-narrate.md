---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula build <out> --pre-narrate` speaks the videos during the build and puts the speech in the site, at `aula-speech/<hash>`. The page then plays it: the browser makes no speech and downloads no voice. The voices are those of `theme.narration.preNarrators`, and the asset cache keeps the speech for the next build and for `aula export`.

A player with prepared speech offers only the pre-narrators of the video, on such a site and on aula-cloud. Before, a video with two or more pre-narrators on aula-cloud also had the live voices of the page.
