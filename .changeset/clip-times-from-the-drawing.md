---
"@beff/aula-cli": patch
---

`aula timeline` gives the second where a clip of `embed` starts in the video.

Before: the second was about 0.15 s late. The command calculated it from the next words.

Now: it is the second at which the clip starts in the player and in the MP4 file.
