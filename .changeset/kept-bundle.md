---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The background process of aula keeps the last bundle of each of the last 8 projects. The next command of a project takes it when no file changed, and does not bundle again. `aula daemon status` prints the folder of each of these projects.
