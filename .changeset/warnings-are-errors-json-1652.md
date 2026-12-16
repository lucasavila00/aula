---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`warningsAreErrors` is a field of `aula.json`, not of the video code (#1652). `"warningsAreErrors": true` makes `aula check`, `aula export` and `aula site` report each warning of every video of the root as an error. The default is false. `AulaVideo` and `AulaSeries` do not take the field. To migrate, remove `warningsAreErrors` from `AulaVideo` and `AulaSeries`, and add `"warningsAreErrors": true` to the `aula.json` of the root.
