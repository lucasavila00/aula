---
"@beff/aula-cli": patch
---

The web app's status line shows the narrator's step inside the build's step, with numbers. For example: "Narrating chapter 1 of 9: downloading the narrator, 12 of 33 MB", then "Narrating chapter 1 of 9: cue 3 of 14". The narrator reads its download as a stream and counts the bytes. Before, it showed no progress, and the line stayed on "Narrating chapter 1 of 9…" during the download. The narrator in the browser and the narrator of the `aula web` server report the same steps. A step that does not change for 30 seconds gets "(longer than usual)".
