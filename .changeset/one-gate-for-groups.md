---
"@beff/aula": patch
"@beff/aula-method": patch
"@beff/aula-cli": patch
---

A group in itself, or nested too deep from the inside, is an error at your line.

**Before:** `a.add(a)`, or `inner.add(outer)` when `outer` has `inner`, stopped `aula check` with a crash and no line. A group that grew from the inside, or by `become`, went over the 500 levels with no error. `m.VGroup(d, d)` had the object two times.

**Now:** `this VGroup cannot be added to itself` and `this VGroup is inside the VGroup that you add to it` (`group-cycle`), with the fix `a.copy()`. The limit of 500 levels counts all levels, also those outside the group. An object is in a group one time, at its last place, as in Manim.

The reference of `@beff/aula-method` also says "cycle" for files that name each other.
