# ADR 51: aula checks the types

## Decision

**The types of a file are correct before its code runs.** A type error is an error of aula: the command ends, and shows the type errors.

| When | The files whose errors count |
| --- | --- |
| The videos load | The entry and the theme of `aula.json`, and the files that they import with an `import` or `export … from` statement |
| A chapter or a thumbnail loads with its `import()` | Its module, and the files that it imports with a statement |
| A command does not load the file | None |

So `aula check <chapter>` works while another agent writes another chapter. A command that loads each chapter checks each chapter.

| Question | Answer |
| --- | --- |
| Which commands? | `check`, `timeline`, `preview`, `export` and `build`. `aula mix` does not: a host runs it after `aula build` accepted the same files ([the mix step](../contracts/build-play.md#the-mix-step)). `CHECKS_TYPES` in [`repository-load.ts`](../../packages/aula-cli/src/repository-load.ts) is the list. |
| Which errors? | Those of the TypeScript files of the author. A package in `node_modules` is not the author's. A link to a package in the project is. |
| An error at the `import()` of a chapter? | It counts when the command loads that chapter. When the author makes the list of chapters in a variable first, the error is at the field `chapters` and names no chapter: it always counts. |
| Which options? | [One file](../../crates/aula-runtime/src/video-tsconfig.json), in the program. `aula install` writes the same file for the editor. aula does not read the `tsconfig.json` of a project. |
| Which types of `@beff/aula`? | Those in the program: the same version as the code that runs. |
| Which compiler? | The native TypeScript 7.1.2: the program `tsc`, in the npm package of the `aula` program. `aula` starts it as a child process, also on a server. The background process keeps one open for each project ([ADR 67](67-one-aula-process-stays-open.md)). |
| How do the two talk? | With the API of TypeScript (`tsc --api`), on the stdin and stdout of the child ([`types`](../../crates/aula-runtime/README.md#types)). |
| Which files does `tsc` read? | None of the project. It asks `aula` for each file and each folder, and `aula` answers from the same file layer as for the code of the videos ([ADR 45](45-files-of-the-cli-and-the-cloud.md)), by the rule of an import ([ADR 58](58-every-file-is-in-the-folder-of-aula-json.md)). |

There is no flag, no setting and no cache: each command makes its own program in `tsc`, and `tsc` asks for each file again. So a command sees each change of a file, a link or a package.

The order of a command:

1. aula loads the entry and the files that it imports with a statement, and runs no code of them. At the same time, `tsc` reads the project.
2. aula checks the types of these files, and then runs their code.
3. An `import()` of a chapter waits for the check of the chapter: some thousandths of a second. The chapters that load together are one question. Then their code runs.

## Why

- aula removes the types and runs the code. Without a check, a missing field is a bad error, and an option that does not exist is a wrong picture with no error.
- The options say what a video has when it runs: ES2024, the import rules of the loader ([ADR 16](16-lazy-entries.md)), and `console`. There is no Node and no page.
- The native TypeScript checks one chapter in some tenths of a second, with about 50 MB of memory.

## Consequences

- aula is a program and a second file of 25 to 28 MB, not one file.
- Microsoft does not promise that the messages of the API stay the same. So aula pins the exact version, and an update of TypeScript can need a change in aula.
- `aula`, and not the system, keeps `tsc` in the project: a defect in `tsc` could read another file.
- On a server, the memory limit of a build is for `aula` and `tsc` together.
- An error of the entry hides those of the chapters: the command did not load them.
- With a type error in a chapter, the code of the entry ran already, so what it wrote with `console` is in the output.
- An author installs nothing for the check and does not run `tsc`.
- A video with a type error does not build, in aula-cloud too.
- An import that aula cannot find, and a syntax error, keep the error of the loader: it has a fix. aula does not check the types of that part.
