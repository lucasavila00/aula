# ADR 67: One aula process stays open

## Decision

**A command that runs the code of a video runs in a daemon: an aula process that stays open in the background.** The `aula` command sends it the work, prints its answer and ends with its exit code.

| Question | Answer |
| --- | --- |
| Which commands? | `check`, `timeline`, `preview`, `draw`, `build`, `export` and `mix`. `install`, `narrate`, `--help` and `--version` run no code of a video: they run in the process of the command. |
| How many daemons? | One for each build of the program and each user. All projects share it. |
| When does it start and end? | The first command starts it. It ends after 10 minutes with no command, when its program file is replaced, or with `aula daemon stop`. |
| What does it keep? | [What aula made](#what-stays-in-memory). Nothing that the code of a video made: each command runs that code in new isolates. |
| What if it cannot start, or a command cannot reach it? | The command ends with an error that names `--isolation process`. It never chooses another way alone. |
| What if it crashes? | Its commands end with an error and the last lines of its log. The next command starts a new one. A command never runs a second time. |

`--isolation` gives the process of a command:

| Level | The process |
| --- | --- |
| `none` | The daemon that all commands share |
| `process` | A daemon for this one command (`aula daemon run --once`), which ends with it |
| `sandbox` | As `process`. The command gets only some files and addresses, and the process that started the daemon looks at its memory and its time. |

**There is one way to run such a command.** The `aula` command is always a client: it sends one message to a daemon, and prints the answers. The messages are the same bytes for each level ([`aula-daemon-contract`](../../crates/aula-daemon-contract)), and the same code runs the command ([`aula-daemon`](../../crates/aula-daemon)). Only the connection is different: a socket for `none`, and the stdin and the stdout of the daemon for `process` and `sandbox`.

### The sandbox

A command that runs code that the person does not trust does not use the shared daemon:

| Why | |
| --- | --- |
| The memory | Much of it is native, and the process does not know which command has it. With one command in the process, its memory is that of the command. |
| The end | A command that does not end is killed with its process. No other command is in it. |
| What stays | A shared daemon keeps things for the next command. Nothing goes from one repository to another here. |

The limits are outside the process that they are for. So they also hold when the code or a native thread hangs.

### The socket

- It is in `$XDG_RUNTIME_DIR/aula`, or in `aula-<user id>` of the folder for temporary files. Only the user can open the folder.
- Its name has the build id of the program, a hash that the linker writes. So a command and its daemon are always the same build, and a message has no version.
- The command makes the socket before it starts the daemon, under a lock. So a connection waits for the daemon, and two commands do not start two daemons.
- A daemon that ends removes its socket first. A command that connects at that moment gets no `Started`, and connects again to a new daemon.
- With `process` and `sandbox` there is no socket, because the sandbox of an agent can forbid them.

### What a command gets

| From the command | The same for each command |
| --- | --- |
| The arguments, the current folder, the home folder, the folder for temporary files, the environment variables, the umask, and the text on stdin for `draw` | The time zone UTC, the language `en-US`, and the low priority |

The limits of `ulimit` and the cgroup of a command do not reach the daemon.

### What stays in memory

| What | For how long |
| --- | --- |
| The compiled engine and the voice models | Until the end of the daemon |
| The last bundle of each of the last 8 projects. A project is the folder of an `aula.json`. | Until no command used the project for 10 minutes |

**A kept bundle is used only when it is the bundle that aula would make now.** The bundler gets each file from aula, so aula writes down each of its questions and the answer ([`recorded.rs`](../../crates/aula-runtime/src/recorded.rs)). The next command asks all of them again:

| Question | Answer that must be the same |
| --- | --- |
| The bytes of a file | Their SHA-256 |
| What is at a path | A file, a folder or nothing, and its size |
| The names in a folder | The names and their kinds |
| The path with no link in it | The path |

One other answer, and aula makes a new bundle. So a file that was not there and is there now counts too. No file time is used, and nothing watches the files. A file that changes while the bundler works gives two answers to one question: aula does not keep that bundle.

The absolute path of the project is a part of what must be equal, so a project never gets the bundle of another one.

## Why

- More than half of the processor time of `aula check <chapter>` is the start of the engine and of the tools. An agent runs this command after each change.
- One daemon for all projects can also give one limit for all their work. A daemon for each project cannot.
- A value that the message does not have is missing in each level. So a test of one level is valid for the other.
- A command that changes its way alone hides a slow start. The error gives the option to add.

## Consequences

- The daemon uses about 200 MB for 10 minutes after the last command.
- The daemon lives in the cgroup or the container of its first command, and ends with it. In CI, it ends with the job.
- A command in a sandbox or a container that sees another file system than the daemon gets the error, not wrong files. The check compares the namespaces of the two processes on Linux. A sandbox with no namespaces that permits sockets is not seen.
