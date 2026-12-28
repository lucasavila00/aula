# ADR 16: A chapter is a lazy `import()`

A command that needs one chapter must not read the others, and an error in one chapter must not stop them.

## The project is modules

- A project is an `aula.json`, the modules that it names (the videos and the themes) and what they import. aula scans no folder, and finds no file by its name.
- `aula.json` is data: aula knows the videos before it runs any code, and a command imports only the videos that it needs.
- Each chapter and the thumbnail of a video are lazy parts: `() => import("./file.ts")`.
- A chapter that loads with an `import` statement is an error.

## How aula loads a module

- [The program](../../crates/aula-runtime/README.md) loads a file only when an import asks for it, and removes the types.
- `@beff/aula` and `@beff/aula-method` come from the program, so the videos and the commands have one engine.
- Only ES modules load. A CommonJS file is an error: there is no wrapper.
- aula gives the bytes of a picture, a font or a clip only when an import loaded that file.
- The code is only in modules: `eval` and `new Function` throw an error. The code of a project has no `WebAssembly` and no `SharedArrayBuffer`.
- A file loads one time in a run, for all isolates. No cache goes from one run to the next.
