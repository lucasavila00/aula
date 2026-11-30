---
"@beff/aula": minor
---

Manim's Python habits work in JS:

- Each node of the picture has one `m.Mobject`, so `===` compares nodes: `group.submobjects[0] === circle` is true. Before, each handle was a new object, and only `a.id() === b.id()` compared nodes.
- `group[i]` is submobject `i` (negative from the end), `group.length` is the number of submobjects, and `for (const mob of group)` goes through them. A mobject with points of its own is not item 0 of itself, as it is in Manim CE: `arrow[0]` is its tip.
- `tracker.animate({ rateFunc, lagRatio, remover })` sets the options of the animation, then takes `setValue` or `incrementValue`, as `mob.animate(opts)` does.
- `s.bringToFront(...mobjects)` (the same as `s.add`) and `s.bringToBack(...mobjects)` change the drawing order, as Manim's `bring_to_front` and `bring_to_back`.
