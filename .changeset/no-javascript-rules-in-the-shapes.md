---
"@beff/aula": patch
"@beff/aula-cli": patch
---

- `plotImplicitCurve` and `m.ImplicitFunction` use one algorithm, and draw a curve as Manim does: lines that cross meet in one point, and a straight line has no waves. Before, there was a gap at each crossing.
- A number that is `NaN` is an error that names the argument in `BarChart`, `roundCorners`, `plotImplicitCurve`, `ImplicitFunction`, `SpiralIn`, `StreamLines`, `choose`, `findIntersection`, the grid lines of a `Rectangle` and the colours of a vector field.
- `findIntersection` refuses lists of different lengths. Before, it used a point at 0 for a missing item.
- `aula check` reads an SVG file with an XML reader. A file that is not correct XML gets the error `asset-file` with the reason.
