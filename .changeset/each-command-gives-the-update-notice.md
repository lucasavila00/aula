---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

**Before:** in nine places, aula gave two inputs of the same kind two different answers.

**Now:** each place has one rule.

- A command that opens a project ends with the line that npm has a later version of aula, also after an error: `speak`, `draw` and `build-cloud` too. An earlier command must have got the answer of npm, and a command that is ended from outside has no such line.
- `aula timeline` gives the line of the card of the intro. It prints the metaphor, the ambient motion and the pace of each chapter that has them, the intro too. It prints the pace of the video also for a video with one chapter.
- A chapter number can start with a zero: `aula check --video <id> 01` is chapter 1.
- `aula install --dry-run` has one line for each step, and the links of the skills are one step. Its exit code is 0. It does not give the names of the skills or the errors of their links.
- A wrong argument after `aula --commit`, `aula --host` or `aula daemon run` has the error of each other wrong argument.
- A chapter with the id `intro` is the error `id-duplicate`, as each other id that two chapters have. The error is in the file of the later chapter and gives the number and the heading of the two. A command that loads only that chapter gives it too.
- `heading`, `accent` and `noticeColor` of a theme must be `"#RRGGBB"`, as `background` and `ink`.
- A wrong default export, or none, has one error for a theme, an intro, a chapter and a drawing. It is at the line of the default export.
- `m.mergeTheme` gives the error "the value is not a theme" for a value that is not an object, `null` too.
