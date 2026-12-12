---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`aula check` on a series now prints each video's result as it finishes, headed on stderr by `checked N/M <id>, <time>` with that video's time, instead of holding every result back until the videos before it in the series finish. A skipped draft prints its skip line at once, with `skipped N/M <id>, <time>`, instead of in one late burst that looked like minutes of work. The final summary (how many passed, failed and were skipped, and the total time) and the exit code are unchanged (#1367).
