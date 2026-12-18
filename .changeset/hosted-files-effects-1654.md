---
"@beff/aula": patch
"@beff/aula-cli": patch
---

Hosted file downloads return an `Either` whose `Left` names what failed, the file and process effects of `aula install` and the root read return `Either` values, and the error a failed download or effect shows is unchanged.
