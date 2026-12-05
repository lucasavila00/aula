---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` and `aula web` stop with a clear error when the project's installed `@beff/aula` version is not the version the CLI was built with, so a mixed-version setup fails at the first command instead of in the browser (#610).
