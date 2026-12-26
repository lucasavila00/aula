# ADR 51: aula checks the types

## Decision

**A command checks the types of all that it asks for, and of nothing else.** A type error is an error of aula: the command ends, and shows the type errors. The code runs at the same time as the check, and nothing that it does leaves aula before its types are correct.

| When | The files whose errors count |
| --- | --- |
| The videos load | The entry and the theme of `aula.json`, the modules of the videos of the command, and the files that they import with an `import` or `export … from` statement |
| A chapter or a thumbnail loads with its `import()` | Its module, and the files that it imports with a statement |
| The module of a video that the command does not use, or a chapter that it does not load | None |

So `aula check <chapter>` works while another agent writes another chapter or another video. A command with no chapter and no `--video` checks them all.

The time of the check of one chapter does not depend on the number of chapters of the project: `tsc` gets no file of the others. It grows a little with the number of videos, because the `index.ts` of the project imports each one.

| Question | Answer |
| --- | --- |
| Which commands? | `check`, `timeline`, `preview`, `export`, `build` and `draw`. `aula mix` does not: a host runs it after `aula build` accepted the same files ([the mix step](../contracts/build-play.md#the-mix-step)). [`project.rs`](../../crates/aula-runtime/src/project.rs) decides it. |
| Which errors? | Those of the TypeScript files of the author. A package in `node_modules` is not the author's. A link to a package in the project is. |
| An error at the `import()` of a chapter? | It counts when the command loads that chapter. |
| Which options? | [One file](../../crates/aula-runtime/src/video-tsconfig.json), in the program. `aula install` writes the same file for the editor. aula does not read the `tsconfig.json` of a project. |
| Which types of `@beff/aula`? | Those in the program: the same version as the code that runs. |
| Which compiler? | The native TypeScript 7.1.2: the program `tsc`, in the npm package of the `aula` program. `aula` starts it as a child process, also on a server. The background process keeps one open for each project ([ADR 67](67-one-aula-process-stays-open.md)). |
| How do the two talk? | With the API of TypeScript (`tsc --api`), on the stdin and stdout of the child ([the runtime](../../crates/aula-runtime/README.md#the-check-of-the-types)). |
| Which files does `tsc` read? | None of the project. It asks `aula` for each file and each folder, and `aula` answers from the same file layer as for the code of the videos ([ADR 45](45-files-of-the-cli-and-the-cloud.md)), by the rule of an import ([ADR 58](58-every-file-is-in-the-folder-of-aula-json.md)). |

There is no flag and no setting. `tsc` keeps the types of the language and of aula, which do not change. Each command makes its own program in `tsc`, and `tsc` asks for each file of the project again. So a command sees each change of a file, a link or a package.

aula tells `tsc` what to leave out:

| The import of | What `tsc` gets |
| --- | --- |
| A chapter or a thumbnail that the command does not load | A small declaration of aula. Its default export is `never`, which is correct at each place. |
| The module of a video that the command does not use | No file. What comes from it is `any`. |

A file that a file of the command imports with a statement is never left out.

The order of a command:

1. aula loads the entry and the files that it imports with a statement, and runs their code. The code says which videos there are.
2. The chapters of the command load. aula asks `tsc` for the errors of the entry, of the chapters and of all that they import: one question.
3. The code of the chapters runs at the same time.
4. What the code or the command prints, writes, sends or starts waits for the answer. Most times the answer is there before. The progress lines of aula in a terminal do not wait.
5. A type error ends all the code of the command, also code that never ends. aula then shows only the type errors.

To show the errors, the program runs again in a new isolate, with the errors and with no code of the project. So a type error has the same form as each other error, also with `--json` and in the metadata file of `aula build --for-server`. `aula draw` needs no second run: its errors are shown by native code.

aula keeps the text that the code of the entry prints, and shows it when the types of the command pass. So a `console.log` in the `index.ts` of the project does not wait, and it checks no other video.

When the code of the entry fails, aula asks for the types of the entry with nothing left out. A type error is before each other error.

## Why

- aula removes the types and runs the code. Without a check, a missing field is a bad error, and an option that does not exist is a wrong picture with no error.
- The options say what a video has when it runs: ES2024, the import rules of the loader ([ADR 16](16-lazy-entries.md)), and `console`. There is no Node and no page.
- The native TypeScript checks one chapter in some tenths of a second, with about 50 MB of memory.

## Consequences

- aula is a program and a second file of 25 to 28 MB, not one file.
- Microsoft does not promise that the messages of the API stay the same. So aula pins the exact version, and an update of TypeScript can need a change in aula.
- `aula`, and not the system, keeps `tsc` in the project: a defect in `tsc` could read another file.
- On a server, the memory limit of a build is for `aula` and `tsc` together.
- A type error takes about 40 ms more to show than with code that waits: the program starts a second time. A check with no type error takes about 50 ms less.
- When the code of the entry never ends, its text comes only at the time limit.
- The check of one chapter does not find an error in the module of another video, or in a list of videos that has a wrong value next to a video that is left out. The check of all does.
- An author installs nothing for the check and does not run `tsc`.
- A video with a type error does not build, in aula-cloud too.
- An import that aula cannot find, and a syntax error, keep the error of the loader: it has a fix. aula does not check the types of that part.
