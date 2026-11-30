---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-narration": minor
---

The project is renamed to aula. The old name is lonim (packages `@beff/lonim`, `@beff/lonim-cli` and `@beff/lonim-narration`, and the command `lonim`). There are no aliases.

- Packages: `@beff/aula`, `@beff/aula-cli` and `@beff/aula-narration`. Change the imports and the dependencies.
- The command is `aula`.
- The config key in `package.json` is `"aula"`.
- `AulaError` and `aulaError` replace the old error class and function.
- The lint rule is `aula/no-catch`.
- The user cache folder is `~/Library/Caches/aula` on macOS, and `$XDG_CACHE_HOME/aula` or `~/.cache/aula` on Linux. Delete the old cache folder.
- The repository is https://github.com/lucasavila00/aula.
