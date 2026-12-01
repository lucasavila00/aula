# Known issues

Limits that we know about and decided to keep for now. Do not report them again. If one starts to cause a real problem, open a new issue that links to the closed issue and says what changed.

| Limit | Why we keep it | Issue |
| --- | --- | --- |
| On the GitHub Pages build, the tiny-voca narrator runs ONNX Runtime Web on one WebAssembly thread. More threads need `SharedArrayBuffer`, and so a cross-origin isolated page, and GitHub Pages cannot send the COOP and COEP headers. | One thread is about 7× real time, and playback needs 1×. A service worker can add the headers, but it costs a reload on the first visit, a risk to cross-origin downloads (Safari has no `credentialless`), and a worker in the path of every request. | #366 |
| The tiny-voca narrator keeps no model file between visits, so each visit downloads it again. | The goal is a fast cold start with no cache (#368). Caching hides that cost instead of removing it. | #369 |
