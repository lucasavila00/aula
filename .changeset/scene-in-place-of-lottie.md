---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula draws its own scene in place of Lottie. The engine records each chapter as a scene. One sampler turns frame k into draw commands. The web app paints them with Canvas 2D in a render worker, and `aula preview` and `aula export` draw them with vello_cpu. lottie-web and velato are gone.
