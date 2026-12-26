---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check`, `timeline`, `preview`, `export` and `build` run the code of the videos while aula checks the types, not after it. With a type error, the command stops the code, shows only the type errors, and writes nothing.
