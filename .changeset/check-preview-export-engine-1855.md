---
"@beff/aula-cli": patch
---

`aula check`, `aula preview` and `aula export` take the rest of their flow rules from the engine: the check-run's thumbnail rule and result, the JSON of an error, the thumbnail path, the order and stop rule of a preview, the scene files, stop rules and clip ffmpeg arguments of an export, and the narration progress line. The output is the same.
