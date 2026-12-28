---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula uses the right file of a clip or a package in cases where it used a wrong one:

- Two versions of a package can have a clip with the same path. Each chapter plays its own clip. Before, one of the two played in both places. The name of a file of a package in a message is now its whole path.
- When the files of two clips change places, aula-cloud shows the chapter as changed.
- A kit that is a link to a folder of the project is one module, also when a file imports it by its path. Before, it loaded two times.
- `aula check` shows the type errors of a file that has an import without `with { type: "json" }` in a file next to it, and those of a file that only `import("./file.ts").Name` names.
