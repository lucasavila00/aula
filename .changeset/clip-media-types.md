---
"@beff/aula-cli": patch
---

`aula export` reads a clip only as an MP4, WebM, WAV or MP3 file, and only from a file. A clip whose content is of another format gives an error with the name of the clip. Before, `ffmpeg` read each format that it knows.
