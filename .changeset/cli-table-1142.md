---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The `aula` command has one table of its commands: the parser, the list of the commands and the help of each command come from it (#1142).

- `aula <command> --help` and `aula help <command>` print the usage of that command: its line, its arguments, its options and its description. `aula help` and `aula --help` print the list of the commands.
- `aula --version` (or `-V`) prints the version of `@beff/aula-cli`.
- Breaking: `aula` with no command prints the list of the commands on stderr and exits with code 1.
- Each argument error has one form, with the hint ``run `aula <command> --help` ``: `missing <out>`, `unexpected argument <x>`, `unknown option -j` (also a short option), `--json is given two times`, `aula check takes no --video`.
- `--port N` and `--host H` are now written `--port <port>` and `--host <host>`.
- METHOD.md links to the command table of docs/agents/cli.md and does not copy it.
