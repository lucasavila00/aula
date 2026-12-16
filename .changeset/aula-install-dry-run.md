---
"@beff/aula-cli": minor
---

`aula install --dry-run` prints each step that `aula install` would do (`would run …`, `would link …`) and changes nothing. It gives the same errors and the same exit code as a real run. A real run now prints each change as `done: <change>`, and a package manager that fails is `cannot run <command>: it stopped with exit code <N>`.
