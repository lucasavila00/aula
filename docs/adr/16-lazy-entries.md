# ADR 16: A repository stays module-based; a lazy part is a dynamic `import()`

## Context

The thumbnail of a video and each of its chapters are separate parts. An error in one part must not stop the others, and a command that needs one part must not read the files of all of them.

## Decision

- aula is module-based: an `aula.json`, an entry module and what it imports. No folder is scanned, and no file is found by its name.
- A lazy part is a field of type `Lazy<T> = () => Promise<{ readonly default: T }>`. The author writes `() => import("./file.ts")`. The chapters and the thumbnail of a video are lazy parts.
- **The `aula` program loads each file when an import asks for it** ([load.rs](../../crates/aula-runtime/src/load.rs)). It finds the file, reads it, removes the types with [oxc](https://oxc.rs) and gives V8 the JavaScript. It writes no file. The time to load one chapter does not grow with the number of the other chapters.
- An error of a module (a syntax error, an import of a file that is not there) is an error of the part that loads it. In a module that loads with the entry, it stops the repository. The error is at its place in the file of the author.
- One loader, `resolveChapters`, calls the thunks of a video and checks its chapters. An entry that can ask for the chapters of a video more than one time calls it through a keyed lazy of its scope ([ADR 17](17-lazy-scope.md)), so they load one time, when a step needs them.
- One check, `chapter-static-import`, reads which modules loaded, and draws nothing. From the entry and each thumbnail module, it follows the `import` statements. A chapter module that it reaches stops the build, at the chapter. So a chapter that comes in with an `import` statement, or a thunk that wraps one (`() => Promise.resolve({ default: chapter })`), is an error.

## The modules that aula loads

| An import of | What the program does |
| --- | --- |
| `./name.ts`, `./name` | It loads the TypeScript file. `.mts`, `.js` and `.mjs` load too, with the end of the name written. |
| `./data.json` | The default export is the value. |
| A picture, a font, a clip | The default export names the file. |
| `@beff/aula`, `@beff/aula-method` | The modules of the program: the videos and the commands have one engine. |
| Another package | It loads the file that the `exports` of its `package.json` give. The packages of a video are a kit or a method. |
| A CommonJS file | An error at the import. aula loads only ES modules, and there is no wrapper. |

## A picture, a font or a clip has the name that its import gave

The default export of the import has the path of the file. aula gives the size and the bytes only of a file that an import of the run loaded: the path in an object that the code made itself is not enough.

## The code is only in modules

`eval` and `new Function` throw an error, and there is no `WebAssembly`, `SharedArrayBuffer` or `Atomics`. A video needs none of them, and the code of a package that needs one does not work.

## Each file loads one time in a run, and no run keeps it for the next

All the isolates of a run share the text of each module. So a file that changes while a command runs gives all its chapters the same text.

There is no cache between runs. The read and the conversion of the 60 modules that a check of one chapter loads take 5 ms, and a cache made no difference that we could measure.

## Consequences

- The entry keeps order and ids in code that TypeScript can check. A kit or a test can create a video in code.
- Each command loads the module of each video in the list, because the id of a video is in its code. It loads no chapter of another video.
- A rule that reads the modules of the project sees those that the command loaded. Only a check of the full project sees all of them.
- A command shows one error of a set of files that load together: the first one.
