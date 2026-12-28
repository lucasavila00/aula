---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The program reads the kind and the length of a clip from the file, one time in a run. Before, each run of a chapter gave all bytes of its clips to JavaScript and to the WebAssembly engine. `aula build` of a project with 325 MB of clips needs 0.7 GB of memory, and needed 2.1 GB.
