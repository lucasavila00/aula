# ADR 51: aula checks the types

## Decision

The commands of an author check the types of the videos while the code of the videos runs. A type error is an error of aula: the command ends, and shows and saves nothing of what the code made.

| Question | Answer |
| --- | --- |
| Which commands? | `check`, `timeline`, `preview`, `export` and `build`. `aula mix` does not: a host runs it after `aula build` accepted the same files ([the mix step](../contracts/build-play.md#the-mix-step)). `CHECKS_TYPES` in [`repository-load.ts`](../../packages/aula-cli/src/repository-load.ts) is the list. |
| Which files? | The entry and the theme of `aula.json`, and each file that they import, with `import()` too. |
| Which errors? | Those of the TypeScript files of the author. A package in `node_modules` is not the author's. A link to a package in the project is. |
| Which options? | [One file](../../crates/aula-install/src/video-tsconfig.json), in the program. `aula install` writes the same file for the editor. aula does not read the `tsconfig.json` of a project. |
| Which types of `@beff/aula`? | Those in the program: the same version as the code that runs. |
| Which compiler? | TypeScript 6.0.3, in the program. It runs in a V8 isolate of its own, on its own thread ([`guard`](../../crates/aula-build/README.md#guard)). |
| When does it start? | Before the bundle. It needs the errors of the bundle only at its end. |

There is no flag, no setting and no cache.

| What happens | What the command does |
| --- | --- |
| The types are correct | It gives the result of the code. |
| A type error | It stops the code at any place, and shows only the type errors. |
| The code fails first | It waits for the check. A type error comes first, because it is often the cause. |
| The code does not end | A type error stops it. |

## Why

- aula removes the types and runs the code. Without a check, a missing field is a bad error, and an option that does not exist is a wrong picture with no error.
- The options say what a video has when it runs: ES2024, the import rules of the bundler, and `console`. There is no Node and no page.
- TypeScript 7 is a native program for each system. The `aula` program is one file, and on a server it starts no other program.

## Consequences

- The output waits in memory until the types are correct. A file that stays, a request to a server and ffmpeg wait too.
- With a type error, the command uses CPU for a result that it drops, and starts a second time to show the errors.
- The isolate of the check uses memory next to those of the command ([ADR 02](02-worker-pool.md)). The memory limit of a build of aula-cloud is for all of them together.
- An author installs nothing for the check and does not run `tsc`.
- A video with a type error does not build, in aula-cloud too.
- TypeScript stays at 6.0.3: it is the last version whose compiler is JavaScript.
- An import that the bundler cannot find, and a syntax error, keep the error of the bundler: it has a fix.
