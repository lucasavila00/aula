---
"@beff/aula": patch
"@beff/aula-cli": patch
---

- `plotImplicitCurve` draws the same curve as `m.ImplicitFunction`: a smooth curve on a grid of 32 × 32 cells. Before, it had its own algorithm, with straight parts on a grid of 39 × 39 cells.
- A number that is `NaN` is an error that names the argument in `BarChart`, `roundCorners`, `plotImplicitCurve`, `ImplicitFunction`, `SpiralIn`, `StreamLines`, `choose`, `findIntersection`, the grid lines of a `Rectangle` and the colours of a vector field.
- `findIntersection` refuses lists of different lengths. Before, it used a point at 0 for a missing item.
- `aula check` reads an SVG file with an XML reader. A file that is not correct XML gets the error `asset-file` with the reason.
