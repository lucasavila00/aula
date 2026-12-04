---
"@beff/aula-cli": patch
---

`aula web` plays the clips and pictures of `embed` rows when it serves a parent folder of projects (`aula web examples`, or a playlist folder). The page asked for `samples/a.wav` at the root of the served folder, and not at `<project folder>/samples/a.wav`, so the video went on in silence.
