---
"@beff/aula-cli": patch
---

`aula web` prints each change that it sees, one line for each fact: a video added or removed, a new order or new titles in the list of videos, the changed files of each video (relative to its folder), and each changed file that no video folder holds (#1230). User-code errors in `aula web` and `aula site` now name the user's files, not the temporary bundle file: the CLI maps their frames through the bundle's source map, as the app does.
