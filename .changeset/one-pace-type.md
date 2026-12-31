---
"@beff/aula-cli": patch
---

The pace of a chapter is one Rust type, `Pace` of `aula-timing`.

**Before:** `aula-check` had a second type for the same numbers, and computed the words a minute, the share of the silence and the mean length of a shot again.

**Now:** the drawing of a chapter and the sum of a video fill these three numbers, and each command reads them. No output changes.
