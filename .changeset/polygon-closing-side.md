---
"@beff/aula": patch
---

A closed polygon always ends with a side back to its first vertex, as Manim CE's `Polygram` does. When the last vertex is on the first, this side has length zero. So `m.Polygon(a, b, c, a)` has 4 cubics, and the tip of a zero vector (in `ArrowVectorField`) has 3 cubics, as in Manim.
