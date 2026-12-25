---
"@beff/aula-cli": patch
---

The engine cuts the audio of a sentence of a voice of aula at the first and the last sound token, and not at its level. So `aula check` gives the same length and the same word times as the audio, to the sample. The cache numbers of the three voices of aula change: their speech is made again.
