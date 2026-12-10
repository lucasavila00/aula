---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`TransformMatchingTex` and `TransformMatchingShapes` with `transformMismatches: true` follow Manim CE (#1211): no copy of the target's parts with no match fades in during the animation. The source's parts with no match morph into them, and the target shows at the end.
