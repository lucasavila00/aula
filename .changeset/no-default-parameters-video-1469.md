---
"@beff/aula-video": minor
---

No default parameters outside the Manim CE API (#1469): the exported functions of this package that had a default now require that argument explicitly — `clock`/`clockPredicted`'s `only` and `names`, `host`'s and `loadVideo`'s/`loadIndex`'s `only`/`glue`, `videoMarkdown`'s `notice`, `wordNotes`' `unclear`, `pictureStills`'/`stillsOf`'s `embeds`, `readyParts`' `none`, the `chars` of `wrapSlideText`/`slideTextScene`, and the label arguments of `viewLabel`/`viewTitle`/`titleOf`/`nextOf`. Pass the former default explicitly.
