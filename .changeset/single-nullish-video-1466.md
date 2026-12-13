---
"@beff/aula-video": patch
---

One nullish value (#1466): `null` and `undefined` mean the same absent value in this package's types and checks (`== null` / `!= null`, `T | null | undefined`). The build's music bed, which used the two spellings for no music and for stems still loading, is now a tagged union (`none` / `loading` / `ready`), and the title card's chapter text in `previewJobs` reads its state from the chapter index. The site bundle's JSON accepts `null` and absent alike for an absent field. Well-formed videos behave as before.
