---
"@beff/aula-cli": patch
---

The background process of aula keeps the TypeScript of each project open, as an editor does. All commands of the project use it, also at the same time. Before, each command started a TypeScript of its own.
