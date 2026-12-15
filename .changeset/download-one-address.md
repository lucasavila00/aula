---
"@beff/aula-cli": patch
---

The downloads of the asset cache no longer fail with `ETIMEDOUT` while `aula check` (also the check of `aula site`) keeps the process busy: the CLI connects to one address of the host, in the order of the system's resolver, instead of Node's 250 ms try of each address, whose timer fired after a busy stretch of the event loop even when the connection was made.
