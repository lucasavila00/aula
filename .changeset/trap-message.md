---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

An error that stops the engine of aula has its text, the video, the chapter and the line. Before, the command stopped with `wasm trap: cannot enter component instance`. When a chapter needs more memory than the engine can have, the error `limit-memory` says so and says what to do. A chapter can now make more than 16 million objects.
