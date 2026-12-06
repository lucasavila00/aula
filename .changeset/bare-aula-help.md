---
"@beff/aula-cli": patch
---

Bare `aula` (no arguments) prints USAGE on stdout and exits 0, the same as `aula help` / `-h` / `--help`, instead of throwing USAGE as an error with a stack trace (#663).
