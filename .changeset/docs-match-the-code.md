---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The estimate of the narration length is now 16.7 characters a second, the rate of the aula-voice narrator. Before, it was 17.4, the rate of Kokoro. The web app uses the estimate for the length of a chapter until the chapter is narrated.

The docs say what the code does: the web app keeps no narration after an edit, `aula tokens` downloads nothing and uses misaki's G2P, and the skill says that `aula web` builds the video again when a file changes.
