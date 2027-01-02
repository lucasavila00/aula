---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Each of these things has one rule in aula, and it is the rule of Manim where Manim has one.

| What | Before | Now |
| --- | --- | --- |
| The hint of the rule `layout-contrast`, when a theme sets `minContrast: 7` | `use a colour with a contrast of 4.5:1 or more` | `7:1 or more` |
| The end of `m.Line` and `m.Arrow` at an object | It could be outside the outline of the object | It is at `getBoundaryPoint` of the object, as in Manim |
| A vertex of `m.Graph` with a label | A dot that is smaller than `m.LabeledDot` | An `m.LabeledDot`, as in Manim |
| `m.isClosed` of a list of points with a gap between 1e-8 and 1e-6 | Open | Closed, as for a mobject in Manim |
| `isClosed` of a mobject with its own `toleranceForPointEquality` | It used 1e-6 | It uses the tolerance of the mobject, as `closePath` and Manim do |
| `getSubpaths`, `getVertexGroups`, `setPoints`, `alignPoints` and the boolean shapes, for two points that are almost the same | Different tolerances | One test of two equal points, `considerPointsEquals` of Manim |
| `getAnchors`, `getPointsDefiningBoundary` and `getBoundaryPoint` of an object with one point | No point, or `[0, 0]` | That point, as in Manim |
| A third number in a point, for example `[1, 2, 3]` | aula ignored it | In an argument that goes to the engine, the error `bad-argument`. In the result of a point function, the error `api-error`. A point is two finite numbers |
| A dimension that is not 0 (x) or 1 (y), for example in `stretch`, `getCoord`, `replace` or `m.FadeTransform` | The error `mobject-bad-dim` or `bad-argument`, or the value of y | The error `bad-argument`. The code `mobject-bad-dim` does not exist |
| The code of an error of `arrangeInGrid`, for example for a wrong letter | `arrange-in-grid` | `bad-argument`, as for a table |
| `s.play` with an animation that was already played | The error `api-error` | The error `animation-consumed` |
| `m.ManimBanner().create()` | Each shape turned about the centre of its box | It turns about its centre of mass, as in `m.SpiralIn` and in Manim |
| `cellAlignment` of a table that has only `rowAlignments` or only `colAlignments` | The letters of `rowAlignments` replaced its y, and its x moved the entries. The letters of `colAlignments` replaced its x, and its y moved the entries | With `rowAlignments`, its x has no effect, and its y is added to the direction of the letter. With `colAlignments`, its y has no effect, and its x is added. This is what `arrangeInGrid` and Manim do |
