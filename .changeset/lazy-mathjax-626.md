---
"@beff/aula": patch
---

Load MathJax with a dynamic `import()` the first time a chapter needs TeX (`m.MathTex` / `m.Tex`), so the web app's main chunk no longer ships it and a video with no math does not download it (#626).
