---
"@beff/aula-method": patch
---

One nullish value (#1466): `null` and `undefined` mean the same absent value in the framework's types and checks (`== null` / `!= null`, `T | null | undefined`), so a rule or kit may pass either spelling for an absent option. Well-formed videos behave as before.
