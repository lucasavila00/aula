---
"@beff/aula": minor
"@beff/aula-method": minor
---

An opt-in base theme of the method (#1402): `AulaVideo` and `AulaSeries` take a `base`, a part of a theme laid over `m.theme` and under the `theme` parts (the nearest `base` applies), and `@beff/aula-method` exports `method(config?)`, the base theme of the method (its style values and its rules, configured ESLint-style with `config.rules`). A part that gives `ruleSet` now adds its rules to the parts before it, nearest part winning per rule id, instead of replacing the whole list. `aula check` warns `theme-no-base` when no base applies to a video (`base: {}` uses only the core). `rules` stays exported for a project that builds its own base theme.
