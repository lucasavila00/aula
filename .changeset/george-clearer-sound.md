---
"@beff/aula-cli": patch
---

The voice `aula/george` has a new model (aula-voice v0.0.16-george), and he sounds clearer.

- **His sound:** the part that makes the sound learned from the public critics of Vocos and BigVGAN v2, and it follows the loudness of the highs of the voiced sounds, from 5 to 12 kHz. So his vowels have less buzz.
- **His pitch and his rhythm:** two small networks make them. Each starts from noise and gives one way to say the text, where the old model gave the average of the ways. The noise is a function of the text, so the same text always gives the same audio.
- **The hyphen:** the English G2P writes the hyphen between two words, and he reads it. Before, "word-for-word" and "word for word" had the same sounds.

The word times change, and he speaks about 3% slower. aula needs 1.8 times as long to make his speech. aula downloads the two new files (the G2P, 3.2 MB, and the voice, 11.8 MB) one time, and makes the stored speech of this voice again. Portuguese and Spanish do not change.
