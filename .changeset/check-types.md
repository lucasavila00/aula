---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula checks the types of the videos. Each command that loads the videos starts the check at the entry of `aula.json` and follows the imports. A type error stops the command, with its file, its line and the code `TS<number>`. There is nothing to install or to set. `aula install` no longer installs `typescript` and `@types/node`.
