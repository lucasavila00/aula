# ADR 51: A command checks the types of what it asks for

aula removes the types and runs the code. Without a check, an option that does not exist is a wrong picture with no error. So a type error is an error of aula: the command ends and shows it. No flag and no setting turns this off.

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

## How

- **The code runs at the same time as the check, and nothing leaves aula before its types are correct:** no output, no file and no program.
- A type error comes before each other error.
- The options are [one file in the program](../../crates/aula-runtime/src/video-tsconfig.json). aula does not read the `tsconfig.json` of a project.
- The compiler is the native TypeScript, a program next to `aula`. aula pins its exact version.
- The compiler opens no file of the project. It gets each one from aula, with [the rules of the files](45-files-of-the-cli-and-the-cloud.md).
