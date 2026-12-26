---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The highlighter of `m.Code` moves from the WebAssembly engine to the `aula` program, as native code. It uses Oniguruma, the regex engine of bat: the first `m.Code` with TypeScript in a command takes about 0.06 s, and not 0.47 s. The program compiles the grammar of a language one time, and all the chapters of a command use it. Before, each isolate compiled it again. The colours are the same, and the engine file is 1 MB smaller.
