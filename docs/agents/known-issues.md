# Known issues

Limits that we know about and decided to keep for now. Do not report them again. If one starts to cause a real problem, open a new issue that links to the closed issue and says what changed.

| Limit | Why we keep it | Issue |
| --- | --- | --- |
| The aula-voice narrator runs on one WebAssembly thread (aula-tts has one thread). Each page is now cross-origin isolated when the browser allows it ([Cross-origin isolation](web.md#cross-origin-isolation), #933), so `SharedArrayBuffer` is there, but aula-tts does not use threads. | One thread is about 30× real time, and playback needs 1×. | #366 |
| Chapter code may use `Math.random()`, `Date` or state outside `rows`. aula does not check or prevent it, so such a chapter can draw differently in `check`, `preview`, `export` and the web app, which each run the chapter again. | aula does not guard against every misuse for now, and it does not touch JS globals. A mobject's `shuffle()` gives the same order in every run. | #414 |
| jco's glue calls `WebAssembly.promising` for each export while the engine loads. Without JSPI (Node 24, Firefox, Safari), each call throws, and the load is slow. `packages/aula-core/src/load.ts` works around it. | The fix is upstream. When a jco release has it, update jco and remove the workaround. | bytecodealliance/jco#2630 (PR bytecodealliance/jco#2631) |
| Each pool worker holds its own copy of the decoded G2P data and voice weights. The engine cannot read them from a `SharedArrayBuffer`. | The component model does not permit a shared memory, and Rust cannot read from a second memory. The pool limits the number of workers by free memory. Reopen when the shared-everything-threads proposal is in wit-component and jco. | #948 |
| The mobjects have `left()`, `right()`, `top()`, `bottom()` and `bounds()`, which are not in Manim. They give the same numbers as `getLeft()[0]`, `getTop()[1]`, `getCorner(m.DL)` and the other Manim getters, so there are two ways to read an edge. | The rest of the API is only Manim's (#1133). These five stay: the Manim form is longer, and the videos, examples and kits use them in about 33 files. | #1129 |
