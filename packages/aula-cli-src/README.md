# aula-cli-src

The sources of the `aula` command. It is a shell: it reads the command line, makes the capabilities, prints, sets the exit code, starts child processes and runs the server of `aula web`. The core packages make every decision.

It is a separate package from `@beff/aula-cli` because the published command is one bundle, with the private core packages inlined. This package has the sources and their tests, and its build writes that bundle into `packages/aula-cli`.
