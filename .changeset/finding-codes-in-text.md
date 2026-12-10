---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The first line of each finding shows its code after the severity, as rustc does: `warning[narration-waits]: the narration waits 2.1 s for this move`. It is the same in `aula check`, `aula timeline` and `aula preview`, and the argument errors of the CLI read `error[wrong-argument]: missing <out>`. `docs/agents/cli.md#finding-codes` lists each code with what it means and how to fix it. Every error that aula makes in TypeScript now has its own code (`not-index`, `no-chapter`, `lexicon-shape`), not the generic `error`. To upgrade, change a script or test that matches `error: ` or `warning: ` at the start of a finding to match `error[` or `warning[`, or better, read `code` from `--json`.
