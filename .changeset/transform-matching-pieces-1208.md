---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`TransformMatchingTex` and `TransformMatchingShapes` follow Manim CE in three more places (#1208). The parts that `keyMap` pairs `FadeTransformPieces` into each other instead of morphing. With `fadeTransformMismatches`, the parts with no match `FadeTransformPieces` into each other, piece by piece, instead of stretching as one group. At the end, the parts of the source are as they were before the animation (Manim's `clean_up_from_scene`), and the target takes their place.
