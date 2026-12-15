---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A chapter that fails stops only itself (#1535). `aula check <folder> <chapter>` (and `timeline`, `preview`) reads and runs only the named chapters: the `timeline` of another chapter is not called, and the `other chapters:` line and the `others` field of `check --json` are gone. The diagnostic of an error that a chapter's code throws starts with `video <id>, chapter <id>: ` (the title card is chapter `title`). In `aula web`, a video with chapters that fail to read shows the diagnostics of every one of them. `aula site` and `aula export` run `aula check` first: an error (with `warningsAreErrors`, a warning too) means no output and exit 1. When a chapter of any video fails, `aula site` writes no site and prints every diagnostic. An import error of a module is Node's own error, as it is: the `stopped by an error in <chapter>` guess is gone.
