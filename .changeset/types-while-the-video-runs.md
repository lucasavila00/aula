---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check`, `timeline`, `preview`, `export` and `build` run the code of the videos while the TypeScript compiler checks the types, not after it. The compiler has its own thread and its own V8 isolate. With a type error, the command stops the code, shows only the type errors, and writes nothing.
