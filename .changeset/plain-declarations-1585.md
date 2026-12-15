---
"@beff/aula": minor
---

The types of `@beff/aula` are one `.d.ts` file for each module, not one large file. Hover in the editor now shows the documentation of each name of `m` (`m.theme`, `m.card`, `m.Text`, `m.FadeIn`, …). Each type that a hover shows can be imported: `Diagnostic`, `Narration`, `ChapterText` and the other types of the results are exports of `@beff/aula`, and the type of each Mobject is `m.Mobject`. The types work with the `lib` of es2022 and no `@types/node`.
