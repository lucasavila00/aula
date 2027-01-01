# aula-cli

<!-- cargo-rdme start -->

## What it is

The `aula` program: the commands of a release in one executable file, with no Node. It knows what a process knows: its
arguments, its environment, its terminal, its signals and its limits.

All the files of the release are in it: the JavaScript that runs the code of a project, the WebAssembly and the player. So
it is not in `aula-runtime`: it compiles again after each change of that JavaScript and after each commit.

## What it refuses

- **The work of a command.** It gives a command its environment and prints its answer. `aula install` is the only work here: it
  starts the package manager of the person and makes links, and needs nothing of the other commands.
- **The rule of the sandbox.** What the code of a project can reach looks right in `src/sandbox.rs`, but one place has the
  whole rule: `daemon` of `aula-runtime`. This crate makes the temporary folder and watches the process.

## What it exports

It is a program, so it exports no Rust. A person or an agent calls the commands of `aula --help`, and `aula-runtime` reads
their arguments. Only other programs of aula call these:

| Arguments | What they do | Who calls it |
| --- | --- | --- |
| `aula --commit` | It prints the hash of the commit that the program is made from. | The scripts that check the packages of a release |
| `aula --host <function>` | It reads the arguments of the function as a JSON array on stdin, and prints its answer as JSON. The functions are `clip`, `clipImage`, `highlight`, `hosted`, `narrations`, `speech.join`, `speech.name`, `voice.files` and `voice.script`. | The tests that run in Node |
| `aula daemon run <socket> <max memory>` | It is the daemon (`daemon` of `aula-runtime`): a process that stays open and runs the commands of its clients. Its stdin is the socket at the path `<socket>`, on which it listens. Its work uses at most `<max memory>` bytes. | `aula`, when no daemon runs |
| `aula daemon run --once` | It is a daemon for one command. The messages are on its stdin and its stdout, and it ends with the command. | `aula --isolation process` and `sandbox` |

The example `aula-compile` compiles the JavaScript of the program with its V8. The build of the program runs it.

## What it does not do

| Work | Who does it |
| --- | --- |
| Read the arguments, and do each command but `install` | `aula-runtime` |
| Put the files of the release over the disk | `Release` of `aula-runtime`. This crate gives it the list of the files and their bytes |
| Decide what is right in a project, and write the report | `aula-check` |
| Make the JavaScript and the pages of the release | `packages/aula-cli` and `packages/aula-player` |

## How it works

It starts two other programs:

| Program | For | Where it is |
| --- | --- | --- |
| `tsc`, the native TypeScript | The types of the videos ([ADR 51](../../docs/adr/51-aula-checks-the-types.md)) | `typescript/tsc`, next to the `aula` program, with the types of the language |
| `ffmpeg` | `aula export` and `aula export-cloud` | On `PATH` |

Each command first reads the settings of the computer, `~/.config/aula/config.jsonc` (`ComputerSettings` of
[`daemon` of `aula-runtime`](../aula-runtime/src/daemon.rs)). When this file is wrong, the command stops.

### Where a command runs

| Command | Where it runs |
| --- | --- |
| `check`, `timeline`, `preview`, `speak`, `draw`, `build`, `export` and `build-cloud`: they run the code of a video | In a daemon |
| `install`, `music`, `player`, `export-cloud` and `daemon` | In the process of the command |
| `--help`, `--version` and wrong arguments | In the process of the command, with no JavaScript |

The first ones always send one message to a daemon and print its answers (`src/client.rs`). The trait `Runner` is the
daemon. Each runner gets the same bytes (`contract` of [`daemon` of `aula-runtime`](../aula-runtime/src/daemon.rs)), and the same code of that
crate runs the command:

| Runner | When | The connection |
| --- | --- | --- |
| `SharedDaemon` | `--isolation none`, the default | A socket. The command starts the daemon when none runs (`src/daemon.rs`). |
| `OwnDaemon` | `--isolation process` and `sandbox` | The stdin and the stdout of `aula daemon run --once`, a child of the command. It makes no socket, because the sandbox of an agent can forbid them. |

`build-cloud` is always in the sandbox, and it takes no `--isolation`. Only native code reaches the folder that it
writes, and the speech server.

With `--isolation sandbox`, the code of the video gets only the files and the addresses of `Permissions`
(`daemon` of `aula-runtime`), and no program but `tsc`, which gets its files from aula. The process of the command ends the daemon
when it goes over its memory or its time (`src/sandbox.rs`). aula-cloud runs its builds in this way.

### The time zone and the language

The code of a video sees the time zone UTC and the language `en-US` on each computer. V8 reads them from the
environment of the process, so the daemon sets `TZ` and `LC_ALL` at its start. `ffmpeg` gets the values of the person.

### Systems

| System | CPU | The oldest version |
| --- | --- | --- |
| Linux | x64, arm64 | Each distribution: the program is static, with musl in it |
| macOS | arm64 | macOS 15 |

There is no program for Windows (WSL runs the Linux one) and none for a Mac with an Intel processor.
`packages/dev-scripts/pack-program.sh` builds the program of a release. Linux builds the one for macOS too,
with Zig and the names of the functions in `packages/aula-cli/macos-sdk/` (`packages/aula-cli/scripts/build-aula.ts`). CI runs all
the tests on Linux x64, and one export of a video on each of the other two. On a Mac it also runs the tests of the
daemon, one time each day.

### The start

The program for Linux has its JavaScript as bytecode of V8 too, next to the text. So a
command does not compile it. The V8 of the program makes the bytecode in the build of the program. The bytecode
does not depend on the CPU of the computer. V8 refuses the bytecode of another version, of other flags or of another
text: each command then fails with an error, and the build of the program is wrong.

The program for macOS has no bytecode: Linux builds it, and cannot start its V8. It compiles the JavaScript at each
start.

Each isolate loads the JavaScript. The text has only ASCII characters (`packages/aula-cli/scripts/build-bare.ts`), so
V8 reads it in the memory of the program, with no copy for each isolate.

V8 compiles the WebAssembly of the engine one time at each start, for all the isolates of the command.

### Limits

| What | Limit |
| --- | --- |
| The memory of a process | The setting `limits.maxMemoryGigabytes`. `--isolation sandbox` and `aula export-cloud` end when they use more. The other commands only start less work at the same time. |
| The time of a command | Only `--isolation sandbox` has one: 60 minutes. |
| One step of the code | The code of a chapter that runs for 60 s with no end stops the command. |
| The JavaScript heap | What V8 chooses for the memory of the computer: 4 GB with 16 GB or more. |

### Work on this crate

```sh
pnpm install
pnpm build:aula                  # makes target/aula and target/typescript
```

It writes the files of the release into `target/aula-files` (`pnpm build:bare`), it compiles their JavaScript
(`aula-compile`), and then it builds the program. The build of the crate stops when that folder is not there, or when git does not give the commit.

`pnpm test rust` runs the tests of `aula-runtime`. The tests of the commands (the tag `program` of
Vitest, `packages/aula-cli/test/program/`) start `target/aula`: run `pnpm build:aula` first. No test
uses the internet.

<!-- cargo-rdme end -->
