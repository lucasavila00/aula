---
"@beff/aula-cli": patch
---

The speech of a voice of aula has its times from its audio. The engine finds where the sound of a sentence starts and ends by its level, and the first word starts there. A word inside the sentence keeps its predicted place in the audio. So in `aula build`, `aula export`, `aula narrate`, `aula mix` and the live player, a move at the start of a sentence starts 0.1 s before the viewer hears its word, and a pause starts where the sound ends. `aula check`, `aula timeline` and `aula preview` keep the predicted times, with no audio: the video can be a little longer or shorter than they say. The cache numbers of the three voices of aula change: their speech is made again.
