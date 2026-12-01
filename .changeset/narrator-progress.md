---
"@beff/aula-cli": patch
---

The web app's status line shows the narrator's step inside the build's step, with numbers. For example: "Narrating chapter 1 of 9: downloading the narrator, 12 of 29 MB", then "Narrating chapter 1 of 9: starting the narrator, 1 of 2: ONNX Runtime and the model", then "Narrating chapter 1 of 9: cue 3 of 14". The tiny-voca narrator reads its download as a stream and counts the bytes. Before, it showed no progress, and the line stayed on "Narrating chapter 1 of 9…" during the download. Every narrator (tiny-voca, Kokoro in the browser and Kokoro on the `aula web` server) reports the same steps. A step that does not change for 30 seconds gets "(longer than usual)".
