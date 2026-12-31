---
"@beff/aula": patch
"@beff/aula-cli": patch
---

Options of `Succession`, of the Transform animations, of `NumberLine` and of `Graph` that did nothing now work, as in Manim.

**Before:** The code took these options with no error, and the picture did not change.

**Now:**

| Call | Option |
| --- | --- |
| `Succession`, `Blink`, `AddTextWordByWord`, `Circumscribe` with a fade | `lagRatio` |
| `Rotate` | `lagRatio`, `pathArc`, `pathFunc` |
| `TransformMatchingTex`, `TransformMatchingShapes` | `lagRatio`, `pathFunc`, `pathArcCenters` |
| `TransformAnimations` | `lagRatio`, `pathArc`, `pathFunc`, `pathArcCenters` |
| `NumberLine` and `Axes` with `includeNumbers` | each option of `decimalNumberConfig`, for example `unit` and `color` |
| `addVertices`, `addEdges` | the options of `vertexConfig` and `edgeConfig` for all the new vertices or edges |

When a Transform animation has `pathFunc` and `pathArcCenters`, `pathFunc` places the points.
