---
"@beff/aula-cli": minor
---

`aula export` now writes the captions as a subtitle track in the MP4 by default and keeps the picture clean. The viewer's player turns the captions on or off; the track is on by default, in the language of the video. `--captions picture` draws the captions in the picture, `--captions srt` writes an SRT file next to the MP4, and `--captions off` writes no captions.
