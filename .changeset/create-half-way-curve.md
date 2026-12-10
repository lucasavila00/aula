---
"@beff/aula": patch
---

`m.Create`, `m.Uncreate` and `getSubcurve`: when a part ends at the start of a curve, the part keeps that curve as a curve of no length, as Manim CE's `pointwise_become_partial`. A square half drawn has 12 points, not 8.
