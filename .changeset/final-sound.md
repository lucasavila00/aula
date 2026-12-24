---
"@beff/aula-cli": minor
"@beff/aula-method": minor
"@beff/aula": patch
---

`aula build --prebuilt` and the new command `aula mix <speech> <out>` mix the final sound of each chapter, the voice and the music, for each prebuilt voice. The site has these sounds in `aula-mix/`, and no speech of a single sentence and no stem of the music.

A page with prebuilt voices plays these sounds in chunks of 10 seconds, so it starts after the first chunk. The web host of the site must answer range requests (`206`). The speed changes the voice and the music together, with the same pitch. The page has no settings of the pauses and of the music.
