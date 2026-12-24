---
"@beff/aula-cli": minor
"@beff/aula": patch
"@beff/aula-method": patch
---

The player loads MathJax (1.7 MB) only for a video or a thumbnail that draws a formula. `aula build` draws each chapter and thumbnail to find the formulas, and writes the result in the manifest of the video (`formulas` of `aula-bundle-<hash>.json`).
