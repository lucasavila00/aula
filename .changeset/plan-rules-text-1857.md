---
"@beff/aula-cli": patch
---

`aula preview`, `aula export` and `aula install --dry-run` take their planning rules and text from the engine: the preview jobs and end lines, the caption pictures of an export, the `--captions` default and output `.mp4` check, and the lines of a dry run. The output is the same. The engine also gives the out-of-date notice only for the commands that print it.
