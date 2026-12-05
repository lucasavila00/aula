---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Each finding of `aula check --json` has a stable `code`. Kit findings (`Finding`, `s.warn`) give their own `code`. Assert on `code` in tests, never on `message`.
