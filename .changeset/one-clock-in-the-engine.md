---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine converts all times between seconds, samples and frames with one clock and one rounding rule, also for the music, the camera, the speed of the player and the sync check of `aula export`. The type `NarrationCatalog` has `frameSeconds`, the seconds of one frame.
