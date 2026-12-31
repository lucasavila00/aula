# ADR 51: A type error stops a check, a build and an export

aula removes the types and runs the code. Without a check, an option that does not exist is a wrong picture with no message. So each command that loads the videos also checks the types.

| Command | A type error is |
| --- | --- |
| `aula check`, `aula build` (with `--prebuilt` too), `aula export`, and `aula build-cloud` for the builds of aula-cloud | An error |
| `aula preview`, `aula timeline`, `aula speak`, `aula draw` | A warning |

It has the code `TS<number>`, its file and its line. It goes the way of each other finding: the text, `--json` and the draft page. The check has no flag and no setting of its own, and `warningsAreErrors` does not change its level.

## Why two levels

What a person keeps, a site or an MP4 file, has no type error. What an author looks at during the work has a warning, so a half-written file does not stop a preview. This is less strict than one level everywhere, and we choose it for speed and convenience.

A build with a type error stops as it does with each other error of the check: the code still runs, and the command gives all its findings.

Many chapters import the same file, so an error in one function must not stop the chapters that do not use it. When the code cannot run, the error of the code stops it.

## Which files

The files that count are those that the command starts from, with all that they import: with a statement, or with `import("…")` in a type.

| The command starts from | When |
| --- | --- |
| The theme of the project | Always |
| The themes of the playlist and of the video | The command uses the video |
| A chapter | The command uses it |
| A thumbnail | The command uses the whole video, or only the thumbnail |

- So `aula check <chapter>` works while another agent writes another chapter.
- Only the files of the author count, not a package in `node_modules`.
- A file that does not load, for example with a missing bracket, has only the error of its load.

## How

- **The check runs at the same time as the code.** The code, its output and its files do not wait for it. Only the end of the command waits.
- The check gives its findings with no level that counts. [The run](../../crates/aula-runtime/src/types/found.rs) gives the level of its command, so nothing that aula keeps has the level of another command.
- The type errors are the first findings of the command, each one time. When the code fails or goes over a limit, they are above that error.
- An import that is only for a type can also be wrong, for example with no file. It has the code of the import and the level of a type error.
- The options are [one file in the program](../../crates/aula-runtime/src/video-tsconfig.json). aula does not read the `tsconfig.json` of a project.
- The compiler is the native TypeScript, a program next to `aula`. aula pins its exact version.
- The compiler opens no file of the project. It gets each one from aula, with [the rules of the files](45-files-of-the-cli-and-the-cloud.md).
