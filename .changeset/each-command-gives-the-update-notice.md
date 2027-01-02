---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

**Before:** in nine places, aula gave two inputs of the same kind two different answers.

**Now:** each place has one rule.

- Each command that opens a project ends with the line that npm has a later version of aula, also after an error: `speak`, `draw` and `build-cloud` too.
- `aula timeline` gives the line of the card of the intro. It prints the metaphor, the ambient motion and the pace of each chapter that has them, the intro too.
- A chapter number can start with a zero: `aula check --video <id> 01` is chapter 1.
- `aula install --dry-run` always has one line for the skills, and its exit code is 0. It does not give the names of the skills or the errors of their links.
- A wrong argument after `aula --commit`, `aula --host` or `aula daemon run` has the error of each other wrong argument.
- A chapter with the id `intro` is the error `id-duplicate`, as each other id that two chapters have.
- `heading`, `accent` and `noticeColor` of a theme must be `"#RRGGBB"`, as `background` and `ink`.
- A theme or a drawing with no default export has the same error as one with a wrong default export.
