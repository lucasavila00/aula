# ADR 16: `aula.json` names each chapter

A command that needs one chapter must not read the others, and an error in one chapter must not stop them.

## The project is modules

- A project is an `aula.json`, the modules that it names (the chapters, the thumbnails and the themes) and what they import. aula scans no folder, and finds no file by its name.
- `aula.json` is data: aula knows each video, with the file of each chapter, before it runs any code. No code can give another file for a chapter.
- aula writes the entry of a run from `aula.json`. It imports the themes with a statement, and each chapter and thumbnail with an `import()`: a command loads only the chapters that it needs.

## How aula loads a module

- [The program](../../crates/aula-runtime/README.md) loads a file only when an import asks for it, and removes the types.
- `@beff/aula` and `@beff/aula-method` come from the program, so the videos and the commands have one engine.
- Only ES modules load. A CommonJS file is an error: there is no wrapper.
- aula gives the bytes of a picture, a font or a clip only when an import loaded that file.
- The code is only in modules: `eval` and `new Function` throw an error. The code of a project has no `WebAssembly` and no `SharedArrayBuffer`.
- A file loads one time in a run, for all isolates. No cache goes from one run to the next.
