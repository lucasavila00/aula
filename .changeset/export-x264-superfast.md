---
"@beff/aula-cli": patch
---

`aula export` now encodes with the x264 `superfast` preset tuned for animation, one thread for each chapter, and the fast AAC coder. The encode uses less CPU, with no visible change to the picture.
