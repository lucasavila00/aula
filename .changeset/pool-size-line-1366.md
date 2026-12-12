---
"@beff/aula-cli": patch
---

One line on stderr when the first worker of the pool starts (#1366): `aula: worker pool: 4 workers on 8 cores`. The size is the one the pool was sized with (one worker for each core this process may use, and not more than the free memory holds), and the cores are the count behind it, so the size of a run can be read at once instead of counted from the lines that load a voice in each worker. A command that starts no worker writes no line. The output of a command that narrates or renders gains this one line; nothing else changes.
