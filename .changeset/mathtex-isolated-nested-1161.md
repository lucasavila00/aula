---
"@beff/aula": minor
"@beff/aula-cli": patch
---

Breaking: `MathTex` and `Tex` have one part for each tex string, as in Manim CE (#1161). An isolated substring (`substringsToIsolate`, the keys of `texToColorMap`) is now a group of its glyphs inside its part, not a part of its own: `m.MathTex("x + y = z", { substringsToIsolate: ["x", "z"] })` has 1 part, not 3. `getPartByTex`, `setColorByTex`, `setOpacityByTex` and `texToColorMap` find the parts and the isolated substrings, as Manim does. Code that indexed an isolated substring as a part (`formula.submobjects[2]`) uses `formula.getPartByTex("z")`.
