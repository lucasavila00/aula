---
"@beff/aula-cli": patch
---

`aula check` on a playlist folder prints progress on stderr: one line `checking N/M <folder>` before each project, and the same count for drafts that it skips. At the end it prints how many projects passed, failed and were skipped, and the total time. A single-project run does not change. `--json` on stdout stays valid.
