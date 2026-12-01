---
"@beff/aula": patch
---

`s.remove(mob)` and the removers remove only `mob` when it is on the stage, as Manim's `Scene.remove` does. A member of `mob` that is also on the stage by itself stays. So `m.UntypeWithCursor` keeps the cursor, as in Manim: the cursor is a member of the text during the animation, and the scene also holds it. Before, the cursor left with the text. A group that is not on the stage still removes its members.
