---
"@beff/aula-cli": patch
---

`aula build-cloud` writes no times in the text file of a video.

**Before:** the file `texts/<sha256>` had the length of each chapter, the time of each item and the timing of each move. No program read them.

**Now:** it has only what the video says and shows. The times are in the play file.
