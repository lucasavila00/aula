---
"@beff/aula-cli": patch
---

`export` and `bundle` now parse their file paths with one shared function. A path with the wrong ending always shows a clean `wrongArgument` error. It no longer throws a plain `Error` with a stack trace.
