---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula export` makes a video of 1920×1080 pixels when you give no `--resolution`: the same size as aula-cloud. The check `picture-too-large` measures a picture at this size.

`aula export --captions picture` always draws the captions in the picture, also when the theme has `captions.on: false`. aula-cloud does the same for a download with the captions in the picture.
