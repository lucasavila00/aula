---
"@beff/aula": minor
"@beff/aula-cli": minor
---

MathJax loads at the first `m.MathTex` or `m.Tex` in Node, not before (#1616). A kit's test file with no formula no longer loads it: its setup module `@beff/aula/vitest` takes about 70 ms less for each file. The `aula` command also loads MathJax only for a video with a formula. The constructors stay sync.
