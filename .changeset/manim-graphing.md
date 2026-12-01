---
"@beff/aula": minor
---

`m` has Manim CE's graphing mobjects, vector fields, point clouds and banner:

- `NumberLine` takes `scaling` (`m.LinearBase`, `m.LogBase`), `labelConstructor` and `tipShape`, and has all of Manim's methods. `m.UnitInterval` is new.
- `Axes` has the methods of Manim's `CoordinateSystem` (`plot` with `colorscale`, `getArea`, `getRiemannRectangles`, `getSecantSlopeGroup`, `getTLabel`, `plotLineGraph`, …). `m.NumberPlane`, `m.ComplexPlane`, `m.PolarPlane`, `m.BarChart` and `m.SampleSpace` are new.
- `m.Graph` and `m.DiGraph`, with the layouts of networkx that Manim names.
- `m.VectorField`, `m.ArrowVectorField` and `m.StreamLines`, with the flow animation.
- The point clouds `m.PMobject`, `m.Mobject1D`, `m.Mobject2D`, `m.PGroup`, `m.PointCloudDot` and `m.Point`, and `m.ManimBanner`.
- `NumberLine` and `Axes` move from `engine.ts` to `graphing.ts`. `axes.plot` has a white stroke by default, as in Manim CE.
