---
"@beff/aula-cli": minor
---

The CLI makes the cues of a video in parallel (#935). `aula check`, `preview`, `timeline`, `script` and `export` give the cues to a pool of worker threads: up to 4, and not more than the cores of the machine. Each thread has its own one-thread copy of the narrator (the same WebAssembly build as the browser), so each cue gives the same samples and word times as before, with any number of threads. A failure in one cue stops the run with the error of that cue, and stops all the threads. Each thread holds its own copy of the model: about 35 MB of weights for aula-voice.
