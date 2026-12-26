---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The code of a chapter runs at the same time as the check of its types. Before, it waited for the check. `aula check <chapter>` takes about 50 ms less. With a type error, the command shows only the type errors, and it prints and writes nothing that the code made. A type error takes about 40 ms more to show. The text of a `console.log` in the `index.ts` of the project comes when the types of the command pass, and it does not make aula check the other videos.
