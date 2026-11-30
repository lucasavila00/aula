---
"@beff/aula-cli": patch
---

A closed output pipe (`aula preview … | head -1`) no longer stops a command. The command ignores EPIPE on stdout, finishes its work and writes all its files.
