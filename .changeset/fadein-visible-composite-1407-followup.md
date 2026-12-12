---
"@beff/aula": patch
---

`FadeIn` reveals only a mobject built hidden as a whole (#1403): a visible composite now ends exactly as built, so members hidden inside it (a label hidden in place, an outline counterpart at opacity 0, a subgroup not drawn) stay hidden, as in Manim. Fading a balance sheet in no longer turns its outline counterparts into opaque fills or draws its hidden labels. The per-member reveal of #1407 is narrowed to the fully hidden target; to reveal one hidden part, fade that part in itself.
