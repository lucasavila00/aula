---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Breaking change:** aula finds the files of a package by the rules of Node for ES modules, with the library `oxc_resolver`, and an import of JSON needs its type.

```ts
import rates from "./rates.json" with { type: "json" };
```

- A package can have wildcards in `exports` (`"./icons/*"`), private names (`#name`) and conditions in its own order.
- These are errors, as in Node: a file that `exports` does not list, and an import in a package with no file extension. aula does not read the field `module` or the condition `browser`.
- `with` on the import of a picture, a clip, a sound, a font or a module is an error. So is a name from JSON (`import { eur }`).
- An `import()` of a path that the code computes is the error `import-not-literal`: write one `import()` for each file.
- The error of an import says what to write. For example, it names `./road.ts` for `./road.js`, and it says that a path starts with `./`.
- An ES module that has the word `require` or `module` loads.
- The check of the types reads the same file of a package as the program.
