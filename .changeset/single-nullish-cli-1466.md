---
"@beff/aula-cli": patch
---

One nullish value (#1466): `null` and `undefined` mean the same absent value in the CLI's types and checks (`== null` / `!= null`, `T | null | undefined`). The Beff formats of outside data the CLI reads — a project's `aula.json`, the page hosts, an older site bundle, and the `package.json` files of the tree — accept `null` and absent alike for an absent field. Well-formed projects, bundles and packages behave as before.
