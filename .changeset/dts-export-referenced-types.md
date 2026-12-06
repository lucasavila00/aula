---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Stop the dts bundler warning about renamed type names. Turn off `--export-referenced-types` in the `@beff/aula` build. The public names on `m` and the types in the package entry stay the same.
