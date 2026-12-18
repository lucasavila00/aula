---
"@beff/aula-cli": patch
---

The web player's pool worker fails a task of an unknown module before it waits for its run to open, so a task posted as the worker starts gets its answer.
