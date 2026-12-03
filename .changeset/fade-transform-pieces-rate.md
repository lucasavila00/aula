---
"@beff/aula": patch
---

`m.FadeTransformPieces` follows its rate function and its lag ratio, as Manim CE 0.22.1 does. It is now one transform: the rate applies once to all the parts. Before, each part kept the default rate `smooth`, so a rate such as `t => t * t` gave a different motion.
