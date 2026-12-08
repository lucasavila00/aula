# Known issues

Limits that we know about and decided to keep for now. Do not report them again. If one starts to cause a real problem, open a new issue that links to the closed issue and says what changed.

| Limit | Why we keep it | Issue |
| --- | --- | --- |
| The aula-voice narrator runs on one WebAssembly thread (aula-tts has one thread). Each page is now cross-origin isolated when the browser allows it ([Cross-origin isolation](web.md#cross-origin-isolation), #933), so `SharedArrayBuffer` is there, but aula-tts does not use threads. | One thread is about 30× real time, and playback needs 1×. | #366 |
| Chapter code may use `Math.random()`, `Date` or state outside `rows`. aula does not check or prevent it, so such a chapter can draw differently in `check`, `preview`, `export` and the web app, which each run the chapter again. | aula does not guard against every misuse for now, and it does not touch JS globals. A mobject's `shuffle()` gives the same order in every run. | #414 |
| jco's glue calls `WebAssembly.promising` for each export while the engine loads. Without JSPI (Node 24, Firefox, Safari), each call throws, and the load is slow. `packages/aula-core/src/load.ts` works around it. | The fix is upstream. When a jco release has it, update jco and remove the workaround. | bytecodealliance/jco#2630 (PR bytecodealliance/jco#2631) |
