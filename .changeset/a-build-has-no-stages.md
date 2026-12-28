---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula build`, `aula build-cloud` and `aula export` have no stages. Each sentence is spoken when the text of its video is there, before the checks end, and each chapter is saved when its speech is there. A build with an error still fails, and the sentences that it spoke stay in the asset cache. A build shows one line of progress: `checked 2/2 videos, spoke 30/41 sentences, saved 3/12 chapters`. `aula export` makes the MP4 file from the saved files of the video, as aula-cloud does, and checks the rules of the project too. `--isolation sandbox` stops a command after 60 minutes, not after 15.
