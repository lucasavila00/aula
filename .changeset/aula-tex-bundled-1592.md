---
"@beff/aula": patch
---

`m.MathTex` and `m.Tex` work from the published `@beff/aula` (#1592). `loadEngine()` of `@beff/aula` loads MathJax too, as the `aula` command does before it runs chapter code, so a kit test or a chapter run makes a formula with no other call. The package bundles the part of MathJax that it uses, in its own chunk, and ships the MathJax license (Apache-2.0) in `dist/licenses/`.
