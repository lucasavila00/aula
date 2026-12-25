---
"@beff/aula-cli": patch
---

The voice `aula/george` has a new model (aula-voice v0.0.8-george). A small network now makes his pitch, his voicing and his energy: it starts from noise and gives one way to say the text, where the old model gave the average of the ways. The noise is a function of the text, so the same text always gives the same audio. His settings have an equalizer that is flat, so it does not change the sound. The word times do not change. aula needs 1.7 times as long to make his speech. aula downloads the new weight file (23.4 MB) one time, and makes the stored speech of this voice again.
