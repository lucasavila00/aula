---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

No `aula` command takes a folder argument (#1589). The root is the current folder: run `aula check`, `aula web` and the others in the folder of `aula.json`, and `--root <folder>` reads the `aula.json` of another folder. A command reads that one folder only: there is no search of the parent folders, and the `not-root` error is gone. `aula tokens --video <id>` reads the texts with the lexicon of that video. The method's skill and rules show the commands with no folder.
