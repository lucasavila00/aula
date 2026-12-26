---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`--isolation sandbox` runs a command on a repository that you do not trust. The code of the video gets only the current folder, the asset cache and a new temporary folder, one address, 4 GB of memory and 15 minutes. It gets no environment variable and starts no other program.

`--cloud <origin>` gives the aula-cloud install of the voice files, in place of the `cloud` of `aula.json`.

`aula build --for-server`, `aula narrate` and `aula mix` write their progress on stdout, one line at a time.
