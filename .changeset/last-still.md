---
"@beff/aula-cli": patch
---

`aula preview` writes the still of a last move near the end of a chapter. The still is at most at the last frame of the preview video. Before, it could be after that frame, and ffmpeg wrote no file. `preview` now fails when ffmpeg writes no still.
