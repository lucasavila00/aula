---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`m.SVGMobject(path, { height, width })` draws an SVG file of the project as vector shapes, as Manim's `SVGMobject` does (#887). Each `<path>`, `<rect>`, `<circle>`, `<ellipse>`, `<line>`, `<polygon>` and `<polyline>` is one shape of a group, with the fill and the stroke of the file. A chapter can move, scale and animate the group and each shape (`m.Create`, `m.Write`, `m.DrawBorderThenFill`, `m.FadeIn`, `m.Transform`). A linear gradient fill is drawn as a gradient in the web player, the preview and the export. `aula check` stops at the call with the name of an element that aula cannot draw (text, a filter, a mask, a picture, a radial gradient).
