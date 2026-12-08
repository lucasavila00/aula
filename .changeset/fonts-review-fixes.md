---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Fonts: the fixes of the review of #889. The project fonts now reach every text, by construction.

Behaviour changes: aula no longer reads WOFF2 files (convert them to TTF or OTF); an italic text in a project family with no italic face is an error (use `m.OBLIQUE` for a slanted copy); a project face has no fallback face; the text parts of `m.Tex` and `m.MathTex` use the house font (or the project's body font), not MathJax's TeX font.

- `defineProject({ fonts: [{ family, path, weight, style }] })` gives one TTF or OTF file of the project folder for each face of a family. A variable file gives each weight of its `wght` axis, and its `ital` or `slnt` axis gives the italic faces. A WOFF, WOFF2 or TTC file is an error that tells you to convert it.
- `m.Text` and `m.MarkupText` take `font`, a family name as Manim's `font`: a family of the project, `"Nunito Sans"` (the house font), `"JetBrains Mono"`, or `"Monospace"` (the family of the mono role). `m.DecimalNumber`, `m.Integer`, the numbers of a number line and `m.Code` take `font`, `role`, `weight` and `slant` too.
- `weight` and `t2w` take a number from 1 to 1000 as well as a Pango name. A project font needs a face of the exact weight, and an italic text an italic face; `slant: m.OBLIQUE` asks for a slanted copy of the upright face. A family, a weight or an italic that has no face is an error at the call (`unknown-font`, `missing-font-weight`, `missing-font-italic`).
- The theme sets the font and the weight of each role: `bodyFont` and `bodyWeight` (every text with no other role), `headingFont` and `headingWeight` (the cards and the docked heading, weight 700 by default) and `monoFont` and `monoWeight` (`m.Code` and `"Monospace"`). `m.Text` takes `role` (`"body"`, `"heading"` or `"mono"`). One resolver gives the face of every text: its `font`, else the theme font of its role, else the built-in face of the role.
- The text parts of `m.Tex` and `m.MathTex` (`\text`, `\textbf`, `\textit`, `\texttt`, and so `m.Title`, `m.BulletedList`, the names of `m.BarChart` and the text labels) are drawn by the engine in the font of their role, not in MathJax's TeX font. With no project fonts, they now use the house font.
- A text keeps the fonts that were set when it was made: a chapter of a project with fonts refuses a text made outside the chapter (`text-outside-chapter`).
- `aula check` reports a font file that is missing, too large or not a font, two files for one face, and a role whose font has no face of its weight, at the `defineProject` call. It measures each text in its own font. A project font has no fallback face: its missing glyphs are warnings.
- The web player, `aula site` and `aula export` read the same font files, so they draw the same glyphs. `aula site` finds the font files by their first bytes, as the engine reads them.
