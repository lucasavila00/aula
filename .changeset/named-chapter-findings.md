---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` and `aula preview` with chapter names print only the findings of those chapters. Their result and their line count only those chapters. When the other chapters have findings, one line gives their count: `other chapters: N errors, M warnings`. `aula check` with no chapter names is not changed.
