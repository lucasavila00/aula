---
"@beff/aula-cli": patch
---

The engine cuts the audio of a sentence of a voice of aula at its first sound token and 0.1 s after its last one, and not at its level. So `aula check` gives the same length and the same word times as the audio, to the sample. The cache numbers of the three voices of aula change: their speech is made again.
