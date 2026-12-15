---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A chapter that fails stops only itself (#1535). `aula check <folder> <chapter>` (and `timeline`, `preview`) reads and runs only the named chapters: the `timeline` of another chapter is not called, and the `other chapters:` line and the `others` field of `check --json` are gone. The diagnostic of an error that a chapter's code throws starts with `video <id>, chapter <id>: ` (the title card is chapter `title`). In `aula web`, a chapter that fails to read or to draw keeps its diagnostics, has a fixed length, and the build makes the other chapters; the player shows the error only while the position is in that chapter. `aula site` leaves out a video with a failed chapter, writes the others, prints the diagnostics and exits with 1. An import error of a module is Node's own error, as it is: the `stopped by an error in <chapter>` guess is gone.
