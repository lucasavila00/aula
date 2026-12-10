---
"@beff/aula": patch
---

`m.DashedLine(a, b).addTip()` puts a tip on the end of the line, as in Manim CE (#1241). `positionTip` and `resetEndpointsBasedOnTip` use `getStart`, `getEnd` and the handles, and `putStartAndEndOn` moves the whole family by `getStart` and `getEnd`, as Manim does. So a second tip on an `Arrow` or a `DoubleArrow` and `putStartAndEndOn` on a `DashedLine` also match Manim now.
