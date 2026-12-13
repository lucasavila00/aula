---
"@beff/aula-cli": minor
"@beff/aula-video": minor
---

`aula.json` declares the root (#1425, #1427): a file beside a root folder with one field, `{ "root": "." }` (the root folder relative to the file; any other field, or a missing `root`, is a `bad-aula-json` error). Each command looks for the nearest `aula.json` from the folder given upward, stopping after the first folder with a `.git` or at the filesystem root — never at a parent `index.ts`. When one is found and the folder given is not its root, the command fails and runs nothing with `error[not-root]`, naming the declared root and the command that selects the video there with `--video <id>`, instead of silently running on the video folder without the root's `base`, `theme` and `warningsAreErrors`. With no `aula.json` found, commands run on the folder given, as before.
