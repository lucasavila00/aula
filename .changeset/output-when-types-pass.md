---
"@beff/aula-cli": patch
---

The program writes the output that waited for the type check as soon as the types pass, also while the code of a video is busy. Before, a line of `console.log` came only at the end of a long synchronous part of the code, so the log of a build in aula-cloud came late. When a file of the cache cannot be written, the run now fails with that error, also when the code waits for something at that time.
