---
"@beff/aula": minor
---

`m.Image("logo.svg")` draws an SVG file as one picture, with its fills, strokes and linear gradients. It moves, scales, rotates and fades as one object, like a PNG. `aula check` parses the file with resvg, the renderer of the export, and stops at the line of the call when the file does not parse or draws nothing. The web player draws an SVG at its own size times the device pixel ratio, so it is as sharp as a PNG of that size.
