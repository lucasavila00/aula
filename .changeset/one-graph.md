---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula finds and reads all the files of a project in one place, for the code, the types, the pictures and the hashes. A file is its real path: two imports of one file, also through a link, give one module.

- **Breaking change:** `import()` in the code of a video or a package is the error `import-dynamic`. Write an `import` statement. `import("./file.ts").Name` in a type is correct. The error `import-not-literal` goes away.
- A symbolic link that leaves the folder of `aula.json` is the error `import-outside` on a computer too, as in aula-cloud.
- `aula check <chapter>` finds the type errors of the themes, the chapter and what they import before it runs them.
- The error `asset-not-imported` goes away: a clip has the identity of its file.
