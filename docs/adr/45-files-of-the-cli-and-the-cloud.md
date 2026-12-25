# ADR 45: The CLI reads the disk; aula-cloud reads only its folders

The code of aula and of the videos runs in a V8 isolate of the build host ([`crates/aula-build`](../../crates/aula-build)). The isolate has no global that reaches a file. Only the function `run(args, host)` of aula gets `host`, and `host.fs` reads and writes the files. aula does not give `host` to the code of a video.
The native drawing of `host.draw` uses the same files.

The program that starts the isolate chooses the files:

| Program | Files | Value |
| --- | --- | --- |
| The `aula` command | All the files of the disk that the person can read or write | `Disk` |
| The `aula` command that a server starts ([`AULA_SERVER`](../contracts/build-play.md#the-variable-aula_server)) | Only the folders that the server gives | `Folders` |

## The CLI

The files of aula itself (its JavaScript, its WebAssembly and the player) are in the program ([`crates/aula-cli`](../../crates/aula-cli)). It gives them from its memory, at a path that no disk can have. All the other paths are those of the disk.

Links that leave the repository work: `npm link`, the store of pnpm and absolute links.

Why: the person trusts their own repository, and a command must work in each folder where Node and the package managers work.

## aula-cloud

A path that leaves the folders is an error. This is also so for a link: its target must be a relative path, and must stay in the same folder of the server. An absolute link is an error, also when its target is in the folder.

Why: the repositories come from other people, and the server holds the files of all the projects.

The rule of `host` is not sufficient for this. The code of a video and the code of aula are in one isolate, so the code of a video can change the JavaScript functions that aula uses. `Folders` is outside the isolate: the code cannot change it.

### The two layers

aula-cloud keeps a build in its folders with two layers. The first is `Folders`, in the program. The second is [Landlock](https://docs.kernel.org/userspace-api/landlock.html), in the kernel ([`crates/aula-cloud-build`](../../crates/aula-cloud-build/src/kernel.rs)): before it starts each aula process of a build, the server takes the rights of the process away, so the kernel refuses each path and each port that the build does not need, also when the code gets out of the isolate.

| Layer | Where | What it keeps |
| --- | --- | --- |
| `Folders` | The program, outside the isolate | A path or a link that leaves the folders is an error, with the code and the message of Node. |
| Landlock | The Linux kernel | Each process of a build (`build`, `narrate`, `mix`) reaches only the files and the one port below. |

| Right | Paths and ports |
| --- | --- |
| Read and write | The repository, the asset cache and the temporary folder of this build |
| Read | The aula program, and the two files that the C library reads to find a host (`/etc/resolv.conf` and `/etc/hosts`) |
| Connect | The port of the server that this step reaches |

The server checks Landlock when it starts: a system without it does not run the server, and the error names the kernel that it needs ([the install page](../cloud/install.md#what-you-need)). There is no build with only one layer, and no setting that turns a layer off.

## What follows

- The two values have the same functions, and an error has the code and the message that Node gives: `ENOENT: no such file or directory, open '/a/b'`. A path that leaves the folders has the code `EACCES`.
- A repository that has a link to a folder outside its checkout builds on a computer. It does not build in aula-cloud if the build reads that link. The error names the path.
