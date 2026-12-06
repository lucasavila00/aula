---
"@beff/aula-cli": patch
---

`aula check` on a playlist runs project checks at the same time. The limit is the CPU count (`env.parallelism`). Results stay in playlist order. Progress lines and the summary on stderr stay the same.
