---
"@beff/aula-cli": patch
---

`aula web` accepts `--host H` (default `127.0.0.1`) so the server can listen on all interfaces with `--host 0.0.0.0`. When binding `0.0.0.0` or `::`, the printed URL uses loopback and notes the bind address (#651).
