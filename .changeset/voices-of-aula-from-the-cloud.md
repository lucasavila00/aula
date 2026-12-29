---
"@beff/aula-method": patch
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
---

The speech server of aula-cloud speaks the voices of aula too, for example `aula/george`. So a program that knows only the contract of the speech server can use each voice of the install. The `aula` program still speaks its own voices itself, and ignores them in the list of a speech server.
