---
"@beff/aula-cli": patch
---

The bundler of `aula` uses 4 threads at most. Before, it started one for each thread of the processor, and most of them only looked for work. `aula check` and the other commands use less processor time.
