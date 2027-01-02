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
| `getAnchors`, `getPointsDefiningBoundary` and `getBoundaryPoint` of an object with one point | No point, or `[0, 0]` | That point, as in Manim |
