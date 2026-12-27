---
"@beff/aula-cli": patch
---

`aula export` and `aula build` end sooner after an error, and the same error comes first in each run.

**Before:** when a sentence or a chapter failed, the command first did much of the other work, and with two errors the one that you saw could change from run to run.

**Now:** no work after the error starts, and you see the first error in the order of the video. The requests to a speech server that run at that moment still end, and their sentences are kept.
