---
"@beff/aula": patch
---

`m.Succession` adds the object of a fade in, a create or a write when its turn starts, as Manim does. Before, it showed that object at full opacity from the start of the succession. Each animation of a succession also finishes at the end of its turn, so a fade out removes its object then.
