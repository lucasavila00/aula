---
"@beff/aula": patch
"@beff/aula-method": patch
"@beff/aula-cli": patch
---

Each number that a video gives to the engine must be finite.

**Before:** `NaN` or `Infinity` passed `aula check` in many calls, such as `m.ArcPolygon`, `m.SurroundingRectangle`, `applyMatrix` and `m.ValueTracker`. The object had a wrong place, or did not show.

**Now:** It is an error at your line, with the call and the argument: `ValueTracker: value must be a finite number; got the number NaN`. A function that gives such a number back to `applyFunction` is an error too. `plot` continues to leave out a place where your function has no value.

With `colorscale`, `plot` now also gives each curve its own colour when the function has no value at some places. Before, the colours after such a place were those of other curves.
