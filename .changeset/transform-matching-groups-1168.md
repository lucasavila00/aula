---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`TransformMatchingTex` and `TransformMatchingShapes` match the parts as Manim CE does (#1168). All the source parts with one key make one group, which morphs into the group of the target parts with that key, so two `x` parts can become three. The source parts with no match move to the centre of the target parts with no match (to the origin when there are none) while they fade out, as Manim's `FadeOut(..., target_position=...)`; the target parts with no match fade in where they are.
