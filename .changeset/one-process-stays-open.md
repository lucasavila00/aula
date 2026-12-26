---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula check`, `timeline`, `preview`, `draw`, `build`, `export` and `mix` run in one background process, which stays open for 10 minutes after the last command. So the next command does not start the engine again. All projects with the same version of aula share the process.

- `aula daemon status` shows it, and `aula daemon stop` ends it.
- `--isolation process` runs a command in a process of its own, which ends with it. `AULA_ISOLATION=process` does this for each command. Use it in the sandbox of an agent: when the background process cannot start, the command ends with an error that says so.
