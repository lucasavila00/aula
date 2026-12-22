---
"@beff/aula": minor
"@beff/aula-method": minor
---

`@beff/aula` and `@beff/aula-method` have only types, no JavaScript and no WebAssembly. The code of both is in the `aula` program of the same version, which runs the chapters and the kits. `tsc` and the editor work as before.

- `@beff/aula` is about 0.6 MB, and was 37 MB. Its license is now MIT: the parts with other licenses are in the program.
- `@beff/aula-method` keeps its skills, `METHOD.md`, `RULES.md`, `REVIEW.md` and `reference/`.

An import of one of them in Node fails: run the code with the `aula` program.
