---
"@beff/aula-cli": patch
"@beff/aula": patch
"@beff/aula-method": patch
---

The error of a callback (an updater, a rate function, a path function) is thrown by the call that the chapter made, and always has a line. A chapter that catches it gets that error, and a later error is reported as itself. A function that returns a wrong value to the engine is an error with that value, and the code `js-callback-threw` does not exist.

A full call stack gives the same output wherever the stack becomes full. When an error stops the check of a video, `aula check` prints the count line and the `next:` line, as for each other error, also for a repository with one video.
