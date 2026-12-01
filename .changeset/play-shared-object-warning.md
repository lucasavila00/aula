---
"@beff/aula": patch
---

`s.play` gives a warning at its line when two of its animations change the same object, such as `group.animate` and `.animate` of a member of the group. The later animation wins for that object, as in Manim, so the change of the earlier one is lost there.
