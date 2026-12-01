---
"@beff/aula": minor
---

Shapes match Manim CE 0.22.1. `Circle`, `Ellipse`, `Dot` and `AnnotationDot` have 8 cubics, and `AnnularSector` and `Sector` have Manim's 72 points and start point: the engine builds every arc as Manim's `Arc` does. `VectorizedPoint` has one point. `DoubleArrow` sets its stroke width from the shaft between its tips. A tip that `addTip` adds turns and scales the tip that is already on, so `CurvedDoubleArrow` keeps its end tip along the path. The default colours are Manim's: `Circle` and `Ellipse` are red; `Polygon`, `Polygram`, `RegularPolygon`, `RegularPolygram`, `Triangle`, `Star` and `ConvexHull` are blue. Give `color` for another colour.
