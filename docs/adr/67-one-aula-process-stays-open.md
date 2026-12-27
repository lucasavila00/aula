# ADR 67: One aula process stays open

An agent runs `aula check <chapter>` after each change, and more than half of its processor time is the start of the engine and of the tools. So a command that runs the code of a video runs in a daemon: an aula process that stays open in the background.

- **There is one way to run such a command.** The `aula` command is only a client of the daemon.
- There is one daemon for each user and each build of the program. All projects share it.
- The first command starts it. It ends after 10 minutes with no command, or with `aula daemon stop`.
- **It keeps only what aula made.** It keeps nothing that the code of a video made: each command runs that code in new isolates.
- **When a command cannot use the daemon, it ends with an error that names `--isolation process`.** It never picks another way alone, because that would hide a slow start.
- When the daemon crashes, its commands end with an error. No command runs a second time.

## The level

`--isolation` is the one setting for the process of a command.

| Level | The process |
| --- | --- |
| `none` | The daemon that all commands share |
| `process` | A daemon for this one command, which ends with it |
| `sandbox` | As `process`, with [only some files and one address](45-files-of-the-cli-and-the-cloud.md), and a limit of the memory and of the time |

## The sandbox

Code that a person does not trust never runs in the shared daemon:

- With one command in a process, its memory is that of the command.
- A command that does not end is killed with its process, and no other command is in it.
- Nothing goes from one project to another.

The process that started the sandbox applies the limits, so they also hold when the code hangs.
