---
"@beff/aula-cli": patch
---

`aula web` serves the pt-BR and es aula-voice weight files at `aula-assets/<sha256>/aula-voice.avw`, the path the page asks for and `aula site --copy-assets` writes; it gave 404 before.
