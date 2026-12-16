---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

New command `aula install`. Run `npx -y @beff/aula-cli@latest install` to install or update aula. It adds `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` at the exact version of the command, and `typescript` and `@types/node`, with the package manager of the lockfile (npm when there is none). It writes a `tsconfig.json` when there is none. It links the skills of `@beff/aula-method` into `.claude/skills/` and `.agents/skills/`. A failed step (for example, no permission to write `.claude/`) does not stop the other steps: it is an `install-failed` error that tells what to do next.

The out-of-date line and the `version-mismatch` hint now name this command. The docs no longer tell you to install the skills from GitHub or to link them by hand.
