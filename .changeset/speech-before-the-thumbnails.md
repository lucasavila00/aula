---
"@beff/aula-cli": patch
---

`aula build --prebuilt`, `aula build-cloud` and `aula export` ask for the speech of the videos while they draw the thumbnails. Before, they first drew the thumbnail of each video. After an error in a thumbnail, `aula check` now also gives the errors of the drawings of the chapters.
