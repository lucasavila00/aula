---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula uses one file for each clip and each package:

- Two folders for one package, for example two versions, are an error (`module-error`). Before, a clip of the second one played the file of the first one.
- When the files of two clips change places, aula-cloud shows the chapter as changed.
- A kit that is a link to a folder of the project is one module, also when a file imports it by its path. Before, it loaded two times.
- `aula check` shows the type errors of a file that has an import without `with { type: "json" }` in a file next to it, and those of a file that only `import("./file.ts").Name` names.
