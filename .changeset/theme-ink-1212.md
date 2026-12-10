---
"@beff/aula": minor
---

`theme.picture.ink`: the colour of a text and a shape that gives none, white by default (#1212). `m.Text`, `m.MathTex`, `m.Tex`, `m.DecimalNumber`, `m.Line`, `m.Square`, `m.Arrow`, `m.Brace`, `m.Dot`, number lines and the other mobjects that are white in Manim when no colour is given take the ink of the video's theme; a colour given on the call wins. A light `background` with a dark `ink` needs no colour on each call. The theme check refuses an `ink` that is not `"#RRGGBB"`. The example `examples/light-theme` shows a light theme.
