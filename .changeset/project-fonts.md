---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A project can give its own font files, and a text can choose its font (#886, #874).

- `defineProject({ fonts: [{ family, path, weight, style }] })` gives one TTF, OTF or WOFF2 file of the project folder for each face of a family.
- `m.Text` and `m.MarkupText` take `font`, a family name as Manim's `font`: a family of the project, `"Nunito Sans"` (the house font) or the built-in `"Monospace"` (JetBrains Mono). Every glyph of `"Monospace"` has the same advance.
- `weight` and `t2w` take a number from 1 to 1000 as well as a Pango name. A project font needs a file of the exact weight. A family or a weight that has no file is an error at the call (`unknown-font`, `missing-font-weight`).
- The theme sets the default font of each role: `bodyFont` (every text with no `font`), `headingFont` (the cards and the docked heading) and `monoFont` (`m.Code` and `"Monospace"`). `m.Text` takes `role` (`"body"`, `"heading"` or `"mono"`). One resolver gives the face of every text: its `font`, else the theme font of its role, else the built-in face of the role.
- `m.Code` takes the mono role's font.
- `aula check` reports a font file that is missing or not a font, two files for one face, and a theme font with no file, at the `defineProject` call. It measures each text in its own font, and its missing-glyph warning uses the faces of that text.
- The web player, `aula site` and `aula export` read the same font files, so they draw the same glyphs.
