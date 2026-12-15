---
"@beff/aula-cli": minor
---

`aula export` draws the captions in the picture by default, as the player shows them: one rounded box in the house font, in the caption band, with the size and the colours of `theme.captions`. `--captions` picks them: `picture` (the default), `track` (a clean picture and a soft subtitle track), `srt` (a clean picture and an SRT file next to the MP4, with its name) or `off` (none). The `--srt` option is gone: use `--captions srt`.
