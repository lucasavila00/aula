---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula build --prebuilt` and `aula mix` save the scene of each chapter, with its pictures, next to its final sound in `aula-mix/`. The page of a prebuilt video paints these scenes. It loads no engine, no MathJax and no code of the video, on a site and on aula-cloud, and a prebuilt site has no such code. So the page shows its first picture after about 1.1 MB and not 5.5 MB.
