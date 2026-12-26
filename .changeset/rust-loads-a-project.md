---
"@beff/aula-cli": minor
---

Rust code now opens a project (a folder with an `aula.json`), loads its modules and checks its types. `aula draw` runs in Rust too: JavaScript runs only the code of the drawing.

- `eval`, `new Function`, `WebAssembly`, `SharedArrayBuffer` and `Atomics` do not work in the code of a video.
- What `console` prints, and the text of an error, has its control characters escaped (`\u{1b}`): only a newline and a tab stay.
- A command ends with an error when the code of the project prints more than 16 MB with `console`.
- aula reads a picture, a font or a clip only when the code imports it.
