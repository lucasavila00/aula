---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula` reads the file of a module when an `import` asks for it. Before, each command first read and converted all the files of the project, so `aula check <chapter>` took longer in a project with more chapters. The program is 22 MB smaller.

- A CommonJS package is an error at its import, `module-error`: use a package that has ES modules.
- `bundle-error` is now `module-error`. A command shows the first error of the files that load together.
- With `aula check --video <id>`, the rules of the repository check only the files that the entry, the theme and that video load. A check with no `--video` still checks all the files.
