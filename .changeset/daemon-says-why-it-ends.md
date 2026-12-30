---
"@beff/aula-cli": patch
---

The log of the background process says why the process ends before a command can see the end.

**Before:** a command that met two background processes at their end could print `the aula daemon ended two times at its start` and a log with only `started`. Nothing said why.

**Now:** the error says that the process was at its end and did not run the command. The log in the error has the reason, for example `takes no new command: a command has another limits.maxMemoryGigabytes`.
