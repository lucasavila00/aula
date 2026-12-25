---
"@beff/aula-cli": patch
---

The `aula` program bundles a repository with Rolldown, in native code. Before, it ran esbuild as WebAssembly.
`aula check`, `aula build` and the other commands use less time. The text of a syntax error is now that of Rolldown:
its file, its line and its column are the same.
