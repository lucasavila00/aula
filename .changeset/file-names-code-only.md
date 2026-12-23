---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

The rule `file-names` checks only the names of code files: `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs`. It does not check other files, for example a `Dockerfile`, and it does not check folders. A kit can give a style to other files with a pattern, for example `"**/*.svg": "snake_case"`. The field `files` of `RepositoryFacts` has only files: `RepositoryFile` has no `kind`, and the type `FileKind` is deleted.
