---
"@beff/aula-cli": patch
"@beff/aula": patch
---

A chapter or thumbnail module that does not build (a syntax error, an import of a file outside the root) is an error of that part only: `aula check`, `aula web` and `aula site` report it at its chapter (`video <id>, chapter <n>: …`), and still bundle and check the other chapters and videos of the root.
