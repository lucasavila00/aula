---
"@beff/aula-cli": patch
---

The engine reads and writes the scene header and the WAV files; no TypeScript reads their bytes. The sampler gives the size, the frames, the background and the pictures of a loaded scene, the engine checks the WAV file of each music stem, and it writes the WAV file of `aula export`. The files and the error texts are the same.
