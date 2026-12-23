# aula-cli

<!-- cargo-rdme start -->

The `aula` program: the commands of a release in one executable file, with no Node.

The program has all the files of its release in it: the JavaScript of the commands, the WebAssembly
and the player. The JavaScript has the commands and their arguments (`run(args, host)`), and
[`aula-build`](../aula-build) runs it. This crate gives it the terminal, the environment and the
files:

| Path | Files |
| --- | --- |
| `/dev/null/aula/…` | The files of the release, from the memory of the program. No disk can have a file at such a path. |
| Each other path | The disk, or the folders of a build on a server |

`aula install` starts the package manager and makes links, which JavaScript cannot do here: this crate
does the plan of [`aula-install`](../aula-install).

`aula export` starts the `ffmpeg` on `PATH`. The program has no ffmpeg in it.

With the variable `AULA_SERVER`, the program runs a build of a server, whose code other people wrote: it
has only its folders, the servers that it needs, and its limits, and it starts no other program.
[Contract 1](../../docs/contracts/build-play.md#the-variable-aula_server) has the variable.

`aula --commit` prints the hash of the commit that the program is made from. It is the only argument
that this crate reads.

### Systems

| System | CPU | The oldest version |
| --- | --- | --- |
| Linux | x64, arm64 | Each distribution: the program is static, with musl in it |
| macOS | arm64 | macOS 15 |

There is no program for Windows (WSL runs the Linux one) and none for a Mac with an Intel processor.
`packages/dev-scripts/pack-program.sh` builds the program of a release. Linux builds the one for macOS too,
with Zig and the names of the functions in `macos-sdk/` (`packages/dev-scripts/build-aula.ts`). CI runs all
the tests on Linux x64, and one export of a video on each of the other two: on a Mac, one time each day.

### Limits

`AULA_SERVER` gives the limits of a build on a server. A person runs their own code, so a command has no time limit. The JavaScript heap has the limit that
Node has on the same machine (4 GB with 16 GB of memory or more). The array buffers and the
WebAssembly memories have no limit, as in Node.

### Work on this crate

```sh
pnpm install
pnpm build:aula                  # makes target/aula
```

It writes the files of the release into `crates/aula-cli/dist` (`pnpm build:bare`), and then it builds
this crate. The build of the crate stops when `dist` is not there, or when git does not give the commit.

`pnpm test build-host` runs the tests of `aula-build`. The tests of the commands (the tag `program` of
Vitest, `packages/aula-cli/test/program/`) start `target/aula`: run `pnpm build:aula` first. No test
uses the internet.

<!-- cargo-rdme end -->
