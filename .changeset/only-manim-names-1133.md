---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Breaking: the API of `m`, the mobjects and the scene `s` has only Manim CE's names (#1133). These aula names are gone; use the Manim way:

- `mob.becomePointsOf(other)`: `mob.become(other)` with an object of the same shape.
- `s.canvas()`: `s.getTopLevelMobjects()`, or `m.VGroup(...s.getTopLevelMobjects())` for one group.
- `mob.fitWidth(w)`: `if (mob.width > w) mob.scaleToFitWidth(w)`.
- the `numDashes` option of `m.DashedLine`: `dashLength`, or `m.DashedVMobject(m.Line(a, b), { numDashes })` for an exact count.
- `m.Polyline(...points)`: `m.VMobject().setPointsAsCorners(points)`.
- `m.settle(anim)`: `anim.begin(); anim.finish();`.

`m.VMobject()` is now named `VMobject` in errors (it was `VGroup`). The few names that are not in Manim on purpose are in the table "Names that are not in Manim" of the API docs, and a test fails on a new one.
