---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The player checks the whole manifest of a video bundle. When a field is missing or wrong, the player refuses the bundle, and the error names the video.

`aula check --snapshot` writes a time that is a whole number as `4.0` and not as `4`. The value is the same.

`TRACKS` of `@beff/aula` has the tracks in the order of the music library: `"major-125"`, `"minor-94"`, `"major-107"`.
