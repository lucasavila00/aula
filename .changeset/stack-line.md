---
"@beff/aula-cli": patch
"@beff/aula": patch
---

An error in a callback (an updater, a rate function) always has its line. Before, when the error was thrown deep in the code of the engine, for example by an updater that calls itself, the error sometimes had no file and no line.
