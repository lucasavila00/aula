---
"@beff/aula": patch
---

The maths of `m` runs in the engine: the colours (`ManimColor`, `HSV`, `interpolateColor`, `colorGradient`), the Bézier helpers (`bezier`, `partialBezierPoints`, `splitBezier`, `subdivideBezier`, `bezierRemap`), the rate functions with an argument (`smooth(t, inflection)` and the others), `lineIntersection`, and the vertices of `RegularPolygon`, `Triangle`, `Star` and `Polygram`. Some results change to Manim CE's: the colour of a mobject mix or gradient truncates as Manim's `to_hex` does (black to white at 0.5 is `#7F7F7F`, not `#808080`); `colorGradient` of one colour from several is the last one; `lineIntersection` of nearly parallel lines (a cross product below 1e-12) is an error; a bad hex colour is an error with `bad-color`. The engine gives a `Polygram` its own class name.
