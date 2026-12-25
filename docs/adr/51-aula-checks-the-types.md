# ADR 51: aula checks the types

## Decision

The commands of an author check the types of the videos first. A type error is an error of aula: it stops the command before any code of a video runs.

| Question | Answer |
| --- | --- |
| Which commands? | `check`, `timeline`, `preview`, `export` and `build`. `aula mix` does not: a host runs it after `aula build` accepted the same files ([the mix step](../contracts/build-play.md#the-mix-step)). `CHECKS_TYPES` in [`repository-load.ts`](../../packages/aula-cli/src/repository-load.ts) is the list. |
| Which files? | The entry and the theme of `aula.json`, and each file that they import, with `import()` too. |
| Which errors? | Those of the TypeScript files of the author. A package in `node_modules` is not the author's. A link to a package in the project is. |
| Which options? | [One file](../../crates/aula-install/src/video-tsconfig.json), in the program. `aula install` writes the same file for the editor. aula does not read the `tsconfig.json` of a project. |
| Which types of `@beff/aula`? | Those in the program: the same version as the code that runs. |
| Which compiler? | TypeScript 6.0.3, in the program. It runs in the first isolate of the command ([ADR 02](02-worker-pool.md)). |

There is no flag, no setting and no cache.

## Why

- aula removes the types and runs the code. Without a check, a missing field is a bad error, and an option that does not exist is a wrong picture with no error.
- The options say what a video has when it runs: ES2024, the import rules of the bundler, and `console`. There is no Node and no page.
- TypeScript 7 is a native program for each system. The `aula` program is one file, and on a server it starts no other program.

## Consequences

- An author installs nothing for the check and does not run `tsc`.
- A video with a type error does not build, in aula-cloud too.
- TypeScript stays at 6.0.3: it is the last version whose compiler is JavaScript.
- An import that the bundler cannot find, and a syntax error, keep the error of the bundler: it has a fix.
