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
| Each other path | The disk |

`aula install` starts the package manager and makes links, which JavaScript cannot do here: this crate
does the plan of [`aula-install`](../aula-install).

It also does the parts of `aula dev` that need the system: the HTTP server, the watch of the folders,
and the signals. The first SIGINT or SIGTERM ends `aula dev` in order, and the next one ends the program
at once.

`aula export` starts the `ffmpeg` on `PATH`. The program has no ffmpeg in it.

`aula --commit` prints the hash of the commit that the program is made from. It is the only argument
that this crate reads.

### Systems

| System | CPU | The oldest version |
| --- | --- | --- |
| Linux | x64, arm64 | glibc 2.28: Debian 10, Ubuntu 20.04, Red Hat Enterprise Linux 8 |
| macOS | x64, arm64 | macOS 13 |

There is no program for Windows (WSL runs the Linux one) and none for musl (Alpine Linux).
`packages/dev-scripts/pack-program.sh` builds the program of a release for its system, and CI runs the
tests of this crate and of `aula-build` on each system.

### Limits

A person runs their own code, so a command has no time limit. The JavaScript heap has the limit that
Node has on the same machine (4 GB with 16 GB of memory or more). The array buffers and the
WebAssembly memories have no limit, as in Node.

### Work on this crate

```sh
pnpm install
pnpm build:bare                  # writes crates/aula-cli/dist: the files of the release
cargo build --release -p aula-cli
```

After a change to the JavaScript, the WebAssembly or the player, run the last two commands again. The
build stops when `dist` is not there, or when git does not give the commit.

`pnpm test build-host` makes the files and runs the tests: they compare each command with the Node
CLI, and run the tests of the CLI that start it (the tag `program` of Vitest) with this program. No
test uses the internet.

<!-- cargo-rdme end -->
