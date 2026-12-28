---
"@beff/aula-cli": patch
---

`aula export` counts 36 MB more for each clip in a chapter: the most that ffmpeg 7 can use, and not the most of a usual run. Before, the chapters with clips that started together could use more than the memory limit.
