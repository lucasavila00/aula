---
"@beff/aula": minor
---

The animation API is Manim CE 0.22.1 in camelCase, on the namespace `m` (`m.Circle`, `m.FadeIn`, `m.UP`). It has Manim CE's arguments and defaults:

- The mobjects: shapes and geometry, arrows and tips, boolean shapes, text (`m.Text`, `m.MarkupText`, `m.Paragraph`, `m.BulletedList`), tables and matrices, braces, numbers, graphs and networks, vector fields, point clouds and `m.ManimBanner`.
- `m.MathTex`, `m.Tex` and `m.TransformMatchingTex`. MathJax draws the LaTeX in Node and in the browser, with no TeX installation.
- `m.Code`: source code with syntax highlighting (bat's grammars and themes, in the font JetBrains Mono).
- The coordinate systems: `m.NumberLine`, `m.Axes`, `m.NumberPlane`, `m.ComplexPlane`, `m.PolarPlane`, `m.BarChart`.
- All of Manim CE's animations, the updaters, the rate functions, the colours and the constants.
- The methods of `Mobject`, `VMobject` and `Scene`. A node of the picture has one `m.Mobject`, so `===` compares nodes, and `group[i]` is a submobject.

The frames match Manim's pixels within a small delta. `docs/agents/api.md` lists the Manim CE names that are out of scope, with the reason for each, and a test compares `m` with the list of Manim CE's public names.
