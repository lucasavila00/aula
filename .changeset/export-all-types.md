---
"@beff/aula": minor
---

`@beff/aula` exports all its types.

**Before:** the package exported only the types of a list, and it removed some members from its declarations. When a kit used another type, `tsc --declaration` stopped with `error TS2883: … cannot be named without a reference to 'Mobject'`.

**Now:** each type is an export, also `Mobject`, `Animation` and `Scene`, and a kit can make its `.d.ts` files. The values do not change: `m`, `AulaChapter`, `AulaThumbnail` and the other functions. `new` of a mobject or of a scene stays a type error.
