---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The highlighter of `m.Code` moves from the WebAssembly engine to the `aula` program, as native code. The program compiles the grammar of a language one time, and all the chapters of a command use it. Before, each isolate compiled it again. The colours are the same, and the engine file is 1 MB smaller.
