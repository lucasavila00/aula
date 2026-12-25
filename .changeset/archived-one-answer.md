---
"@beff/aula-cli": patch
---

aula-cloud: one function decides the answer for an archived project, so each action of the web app and each MCP tool gives the same one. An admin who reads the project gets "the project … is archived", also from **Retry**. Each other person gets "there is no project …", and the tool `remote` says that the address is taken. Before, each action had its own answer: 403, 404 or a text.
