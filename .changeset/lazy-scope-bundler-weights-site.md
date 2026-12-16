---
"@beff/aula-cli": patch
---

`aula web` reads aula-voice's weight file one time and keeps it for the run of the server. A failed read stays failed until you start the server again.
