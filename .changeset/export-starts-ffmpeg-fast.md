---
"@beff/aula-cli": patch
---

The background process of aula keeps one voice model for all asset caches, and it starts ffmpeg without a copy of its own memory tables.

**Before:** the process read the voice again for each asset cache and kept each copy. It also copied its memory tables at each start of ffmpeg, so `aula export` was slower when the process was larger.

**Now:** the process keeps one copy of the voice, and the start of ffmpeg does not depend on the size of the process.
