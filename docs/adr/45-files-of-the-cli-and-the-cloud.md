# ADR 45: The CLI reads the disk; aula-cloud reads only its folders

The code of aula and of the videos runs in V8 isolates of the runtime ([`crates/aula-runtime`](../../crates/aula-runtime)). An isolate has no global that reaches a file. Only the functions `run(args, host)` and `serve(start, host)` of aula get `host`, and `host.fs` reads and writes the files. aula does not give `host` to the code of a video.
The native drawing (`host.draw`) and the native voice (`host.voice`) use the same files.

The program that starts the isolates chooses the files, the same for each isolate:

| Program | Files | Value |
| --- | --- | --- |
| The `aula` command, and the background process that runs it ([ADR 67](67-one-aula-process-stays-open.md)) | All the files of the disk that the person can read or write | `Disk`, with the umask of the command |
| The same with `--isolation sandbox` | Only the current folder, the asset cache and a new temporary folder | `Folders` |
| The `aula` command that a server starts ([`AULA_SERVER`](../contracts/build-play.md#the-variable-aula_server)) | Only the folders that the server gives | `Folders` |

## The CLI

The files of aula itself (its JavaScript, its WebAssembly and the player) are in the program ([`crates/aula-cli`](../../crates/aula-cli)). It gives them from its memory, at a path that no disk can have. All the other paths are those of the disk.

Links that leave the repository work: `npm link`, the store of pnpm and absolute links.

Why: the person trusts their own repository, and a command must work in each folder where Node and the package managers work.

## aula-cloud

A path that leaves the folders is an error. This is also so for a link: its target must be a relative path, and must stay in the same folder of the server. An absolute link is an error, also when its target is in the folder.

Why: the repositories come from other people, and the server holds the files of all the projects.

The rule of `host` is not sufficient for this. The code of a video is in the same isolates as the code of aula, so the code of a video can change the JavaScript functions that aula uses. `Folders` is outside the isolates: the code cannot change it.

## What follows

- The two values have the same functions, and an error has the code and the message that Node gives: `ENOENT: no such file or directory, open '/a/b'`. A path that leaves the folders has the code `EACCES`.
- A repository that has a link to a folder outside its checkout builds on a computer. It does not build in aula-cloud if the build reads that link. The error names the path.
