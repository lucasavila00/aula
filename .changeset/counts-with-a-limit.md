---
"@beff/aula": patch
"@beff/aula-method": patch
"@beff/aula-cli": patch
---

A count or a step that is wrong is an error at your line, before the engine makes the curves.

**Before:** `m.Arc`, `m.RegularPolygon`, `m.Star` and `m.DashedVMobject` had no limit of 100 000 curves. A count of -1 became 4 294 967 295 and stopped the engine, and 2.5 became 2. A `tRange` with a step of 0 did not end.

**Now:** A count of the author is a whole number up to 100 000, and the step of a range is more than 0 and gives at most 100 000 values. The error names the call and the argument: `RegularPolygon: n must be a whole number >= 3; got the number 2.5`.

A path of many curves also keeps its shape when it gets more curves. Before, `insertNCurves(40000)` on a line of 60 000 curves cut off the last 28% of the line.
