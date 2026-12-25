---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The `aula` program checks the types with the native TypeScript 7.1.2 (`tsc`), which is in the npm package of the program, and not with TypeScript 6 in V8. The check of one chapter takes some tenths of a second. It counts only the errors of the files that the command loads: a type error in one chapter does not stop `aula check` of another chapter.
