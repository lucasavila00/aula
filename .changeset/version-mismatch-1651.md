---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

When `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` have different versions, each `aula` command stops with `version-mismatch`. The error gives the three versions and a `pnpm add` hint. `--help` and `--version` still print.
