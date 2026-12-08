---
"@beff/aula-cli": minor
---

The CLI has one worker pool (#938), and it makes the cues of a video in parallel on it (#935). The pool has one worker process for each CPU. It starts a worker when a task waits, and it stops its workers when the command ends.

- `aula check`, `preview`, `timeline`, `script` and `export` give all the cues of the video to the pool at once. Each worker loads its own copy of the narrator (the same WebAssembly build as the browser), so each cue gives the same samples and word times as before, with any number of workers. Each worker holds its own copy of the model: about 35 MB of weights for aula-voice. A cue that fails stops the narration with its error, and stops the other cues.
- The chapters of `preview` and `export` render as tasks on the same pool, in place of one new process for each chapter.
- The projects of a playlist `aula check` are tasks on the same pool, in place of the check workers.
