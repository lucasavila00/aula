---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
"@beff/aula-method": minor
---

Contract 1 makes `thumbnail`, `times.narration` and `narration` required. A field with no value is `null`. It is never absent.

`aula site --json-metadata` writes each of the three fields. Without `--thumbnails`, `thumbnail` is `null`. Without `--narration`, `times.narration` and `narration` are `null`.
