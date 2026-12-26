---
"@beff/aula-cli": patch
---

The runtime of the `aula` program can keep the compiled engine and the voice models from one command to the next, and another thread can stop a command. The program still runs one command in each process, so nothing changes for a person yet.
