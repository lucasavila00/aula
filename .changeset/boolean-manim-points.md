---
"@beff/aula": patch
---

`m.Union`, `m.Intersection`, `m.Difference` and `m.Exclusion` give Manim CE's points in Manim's order. The engine now uses Skia's path operations (valo-pathops, a Rust port of Skia), then skia-pathops' contour directions and start points, as Manim does. Each outline starts at Manim's corner and has Manim's closing curve of length zero. A `Transform` from a boolean shape now moves as in Manim: when it aligns the points, it drops the closing curves of length zero, as Manim's `align_points` does.
