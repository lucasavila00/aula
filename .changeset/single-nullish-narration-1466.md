---
"@beff/aula-narration": patch
---

One nullish value (#1466): `null` and `undefined` mean the same absent value in this package's types and checks (`== null` / `!= null`, `T | null | undefined`). Well-formed videos behave as before.
