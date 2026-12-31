---
"@beff/aula": patch
"@beff/aula-method": patch
"@beff/aula-cli": patch
---

Counts that the engine multiplies have a limit for their product: 100 000 for things that it makes, such as the cells of a grid. The steps of `StreamLines` have the limit 5 000 000, and the pairs of vertices of the `spring` layout 50 000 000.

**Before:** Each count had a limit, but not the product. `m.StreamLines` with two ranges of 90 000 values did not end, and `arrangeInGrid({ rows: 2 ** 30 })` stopped the engine with "an engine bug, not a chapter error".

**Now:** The call gives an error at your line, before the work: `Mobject.arrangeInGrid: rows × cols is 65 536 × 65 536 = 4 294 967 296; the limit is 100 000`. The same is true for `ArrowVectorField`, `StreamLines`, the `spring` layout of `m.Graph`, `thickDiagonal`, `repeat`, and the tabs of `m.Text` and `m.Code`.
