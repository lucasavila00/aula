---
"@beff/aula": minor
---

Breaking: five small differences from Manim CE are gone (#1169).

- `mob[i]`, `mob.length` and `for (const x of mob)` use `mob.split()`, as Manim's `__getitem__`, `__len__` and `__iter__`: a mobject with points of its own is item 0 of itself. `arrow[0]` is now the arrow and `arrow[1]` its tip; a group without points of its own is unchanged. Use `mob.submobjects[i]` for a submobject.
- `m.Rectangle(color, opts)`: the colour is the first positional argument, as in Manim. `m.Rectangle({ color })` still works.
- `m.Unwrite(mob, { reverse: false })` leaves the mobject on the scene with no points, as in Manim. `reverse: true` (the default) still removes it.
- `m.DrawBorderThenFill(mob)` draws each outline 2 wide when no `strokeWidth` is given, as in Manim, not in the stroke width of the part.
- `vector.coordinateLabel()` gives a `Matrix` (`MatrixMobject`), as in Manim, not a `MathTex`.
