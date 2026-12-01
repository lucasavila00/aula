---
"@beff/aula": patch
"@beff/aula-cli": patch
---

Frames match Manim's pixels within a channel delta of 12. The camera uses Manim's frame width, 128/9 units (about 60.05 px a unit at 854×480, not 60). The renderer draws curves and stroke outlines within 0.025 px, not vello_cpu's 0.25 px. The miter limit is Cairo's 10, not 4.
