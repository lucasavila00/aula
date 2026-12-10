---
"@beff/aula": minor
"@beff/aula-cli": patch
---

Breaking: more aula-only names leave the API of `m`, and the `…ByTex` methods match parts as Manim CE does (#1153, #1155).

- `m.lerp(a, b, t)`: use `m.interpolate(a, b, t)`, which gives the same point.
- `mob.id()`: compare two mobjects with `a === b`.
- `mob.contains(x)`: `mob.submobjects.includes(x)` for a child, or `mob.getFamily().includes(x)`.
- `mob.hasUpdaters()`: `mob.getFamilyUpdaters().length > 0`.
- `formula.getPartsByTex(tex)`: filter `formula.submobjects` with `formula.texStrings`.
- `formula.indexOfPartByTex(tex)`: `formula.indexOfPart(part)` with the part of `formula.getPartByTex(tex)`.
- `NumberLine.createLabelTex`, `BarChart.createBar`, `BarChart.addBars`, `Graph.init` and `VectorField.setUp` (also on `ArrowVectorField` and `StreamLines`) were Manim's private steps: they are no longer methods.
- `getPartByTex`, `setColorByTex`, `setOpacityByTex` and `setColorByTexToColorMap` match a part when its LaTeX is the text, as in Manim CE: `setColorByTex("c", …)` no longer colours the part `"c^2"`. The `substring` and `caseSensitive` options are gone (Manim ignores them).
- The hint of the shape limit (`limit-shapes`) names `m.VMobject().setPointsAsCorners(points)` instead of the removed `Polyline`.
