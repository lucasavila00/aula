---
"@beff/aula-cli": patch
---

`aula web`: the page shows no buffering. The seek bar shows only the played part, not the parts that are ready. The chapter list shows all chapters the same: no grey chapters. The player keeps one rule: playback starts, and starts again after a seek, when 1 s after the position is ready (or the rest of the video, when less is left). The build state has no `ready` spans and no `complete` flag on the chapters.
