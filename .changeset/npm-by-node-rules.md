---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Breaking change:** aula finds the files of npm packages by the rules of Node, with the library `oxc_resolver`, and an import of JSON needs its type.

```ts
import rates from "./rates.json" with { type: "json" };
```

- A package can have wildcards in `exports` (`"./icons/*"`), private names (`#name`), conditions in its own order, and imports with no file extension. An ES module that has the word `require` or `module` loads.
- A file that `exports` does not list is an error, as in Node.
- `with` on the import of a picture, a clip, a sound, a font or a module is an error. So is a name from JSON (`import { eur }`).
- The check of the types reads the same file of a package as the program.
