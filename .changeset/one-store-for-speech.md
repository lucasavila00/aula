---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula build` speaks only the sentences that changed.

**Before:** when one sentence of a paragraph changed, a build with no `--prebuilt` spoke all the sentences of the paragraph again. A new pause between the sentences did the same, and a build that stopped in the middle of a paragraph lost the sentences that it finished.

**Now:** a change of one sentence speaks one sentence, a new pause speaks none, and a build that stops keeps each sentence that it finished. After a build with `--prebuilt`, a build without it speaks no sentence again. The times and the loudness of a video are the same as before.
