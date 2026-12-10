---
"@beff/aula": minor
"@beff/aula-cli": minor
---

A chapter can import the text of a file of its video: `import text from "./samples/area.ts?raw"` gives the file as a string (#1176). `aula check`, `preview`, `export`, `aula web` and `aula site` load it, and `@beff/aula` gives its type. Give the text to `m.Code({ codeString })`: a code sample in a `.ts` file of the video is a module that `tsc` checks, so the code on screen does not go stale when the API changes.
