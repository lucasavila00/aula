---
"@beff/aula": minor
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The core has no Node import and no module state.

- `@beff/aula` does not import `node:util`. `defineChapter`, `defineProject` and each row keep an `Error` made at the call. The host reads its frames when the chapter runs. The web app needs no `node:util` alias.
- `Host.stack` is removed. `Host.frames(error)` gives the frames of an error: of a call that the core keeps, or of a thrown error. `v8Frames` of `@beff/aula/run` reads the V8 text of Node, and it is the default host's. A host that you make: `{ frames: v8Frames, name, exists }`.
- `ChapterDefinition.place` and `ProjectDefinition.place` are removed. Each has `call: Error`. For the file and line of the define call, use `definedAt(definition)` of `@beff/aula/run`.
- `m.Code` with a `language` that has no grammar throws at the call. Before, the code was plain text and `aula check` gave a warning. The hint lists the grammars. With no `language`, the code is plain text.
- The WIT `code` returns the `mobject`. The `code-block` record and its `warning` field are removed.
