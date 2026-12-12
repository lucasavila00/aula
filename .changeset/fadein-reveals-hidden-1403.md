---
"@beff/aula": patch
---

`FadeIn` reveals a mobject built hidden: a member at opacity 0 (`setOpacity(0)`) now ends the fade at full opacity instead of staying invisible (#1403). A mobject at any opacity above 0 ends at its own opacity, as in Manim: a hollow shape stays hollow and a shape at opacity 0.5 ends at 0.5.
