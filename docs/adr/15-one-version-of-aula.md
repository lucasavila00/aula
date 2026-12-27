# ADR 15: A project uses one version of aula

The CLI, `@beff/aula` and `@beff/aula-method` are released together. With two versions, a command would run a video against another API than the one of its author.

- **Each command that runs the code of a project first compares the three versions, as text.** A difference is the error `version-mismatch`, with the command that repairs it. No setting turns it off.
- `aula install` does not check: it must be able to repair a mismatch.
- **npm installs the program.** `@beff/aula-cli` has one optional package for each system, at the same version. The `aula` command looks in no other place and downloads nothing.
