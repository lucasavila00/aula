---
"@beff/aula-cli": patch
---

The last line of `aula timeline` writes the length of the intro as it writes each other length.

**Before:** `Length: 4 min 12 s (intro 12 s)`, and `(intro 75 s)` for an intro of more than a minute.

**Now:** `Length: 4 min 12 s (intro 12.4 s)`, and `(intro 1 min 15 s)`.
