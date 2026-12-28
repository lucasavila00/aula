# ADR 16: One graph finds and reads all the files of a project

A command that needs one chapter must not read the others, and an error in one chapter must not stop them. Each part of aula must use the same file for an import: the code, the types, the pictures and the hashes.

## The files that start

- `aula.json` names each theme, each chapter and each thumbnail. aula scans no folder, and finds no file by its name.
- One function says which of these modules a command uses. The command starts from them, and only their errors stop it. So a video that is not written yet stops no command on another video.
- aula knows all the files of a command from the text of the code, before any code runs. So an `import()` is an error: write an `import` statement.

## The graph

- One type, `Graph` in [the program](../../crates/aula-runtime/README.md), finds and reads each file, and has what it imports. All other code asks the graph.
- A file has one identity: its real path, with no link in it, from the folder of `aula.json`. Two imports of one file give one module.
- The name of a file in a message only goes out. No code finds a file by that name.
- A run has one content for each file. The graph reads code and data one time, and keeps them. It reads a picture, a clip or a font each time that something needs the bytes, because these can be larger than the memory. It keeps only the hash: other bytes at a later read are an error.
- The files of a chapter are those that the chapter and its themes reach. The graph reads no other file for it.

## How aula loads a module

- The program loads a file only when `aula.json` or an import of a loaded file names it, and removes the types.
- `@beff/aula` and `@beff/aula-method` come from the program, so the videos and the commands have one engine.
- Only ES modules load. A CommonJS file is an error: there is no wrapper.
- aula gives the bytes of a picture or a font only when an import names that file. Of a clip, the code gets only the kind and the length: the program reads them from the file, one time in a run.
- The code is only in modules: `eval` and `new Function` throw an error. The code of a project has no `WebAssembly` and no `SharedArrayBuffer`.
- All isolates of a run get the same text of a file. No cache goes from one run to the next.
