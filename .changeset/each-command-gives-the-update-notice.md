---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

**Before:** only `aula check`, `timeline`, `preview`, `export` and `build` said that npm has a later version of aula, and not when a limit ended the command.

**Now:** each command that opens a project ends with this line on stderr, also after an error: `speak`, `draw` and `build-cloud` too.
