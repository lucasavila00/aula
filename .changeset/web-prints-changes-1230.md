---
"@beff/aula-cli": patch
---

`aula web` prints each change that it sees, one line for each fact: a video added or removed, a new order or new titles in the list of videos, the changed files of each video (relative to its folder), and each changed file that no video folder holds (#1230). The frames of the user's code in `aula web` and `aula site` now map through the bundle's source map to the files of the folder.
