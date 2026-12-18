---
"@beff/aula-cli": patch
---

`aula web` waits for a build in flight when it stops, and the web player's pool worker opens its run before it serves tasks, so the page loads its videos and the splash ends.
