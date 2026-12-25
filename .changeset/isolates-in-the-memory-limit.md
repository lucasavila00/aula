---
"@beff/aula-cli": patch
---

On a server (`AULA_SERVER`), a command starts only the V8 isolates that its memory limit can hold, also on a computer with many cores. A command starts at most one isolate for each chapter: the steps of one chapter follow each other.
