---
"@beff/aula-cli": patch
"@beff/aula": patch
---

**A `show` with no function is the error `show-open-move` of `aula check`, `aula build` and `aula build-cloud`.** Before, only `aula export` gave this error, and the other commands counted the open moves and passed. So an unfinished video cannot be published on aula-cloud: its build fails. Give the `show` its move, or make it a hold with `(() => {})`. `aula timeline` and `aula preview` work with open moves, and count them. The count line of `aula check` and its `--json` have no number of open moves: they are in the errors.
