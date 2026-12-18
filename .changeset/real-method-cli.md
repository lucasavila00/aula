---
"@beff/aula-cli": patch
---

`aula site` and `aula web` load the real `@beff/aula-method` from the CLI's bundle instead of a stub, so the timeline and still frames computed by the CLI use the same method as the page. The built workspace gives each video an empty rule set, so these commands and the page show no rule findings.
