---
"@beff/aula": minor
---

Shapes and layout take Manim CE's options (issue #149):

- Every shape takes the style options `color`, `fillColor`, `fillOpacity`, `strokeColor`, `strokeWidth` and `strokeOpacity`: `m.Circle({ radius: 1, color, fillOpacity: 0.5 })`. `Polygon` and `Polyline` take them after the points, `RegularPolygon`, `Star` and `Triangle` after `n`.
- `m.Line(start, end, { buff, pathArc })`, and `m.Arc({ arcCenter })`.
- `m.Text(text, { t2c })` colours each match of a key, or a slice `"[start:end]"` of the text.
- `nextTo` and `arrange` take `alignedEdge`. `arrange` takes `center`.
- `alignTo` takes a point, and its direction is `ORIGIN` by default.
- `mob.width = w` and `mob.height = h` scale the mobject, as in Manim.

Behaviour changes:

- `arrange` moves the group to the origin, as in Manim. Before, it kept the center of the group. To keep the old place, call `moveTo` after `arrange`, or give `center: false` (the first submobject stays where it is).
- `arrangeInGrid(rows, cols, { buff })` is `arrangeInGrid({ rows, cols, buff })`. A missing count fits all the submobjects, and too few cells is an error.
- `Dot`'s `color` option now also sets the stroke colour (its stroke width stays 0).
