---
"@beff/aula-cli": patch
---

The voice `aula/george` has a new model (aula-voice v0.0.14-george), and it sounds clearer. The part that makes the sound learned from the public critics of Vocos and BigVGAN v2. Two small networks make his pitch and his rhythm: each starts from noise and gives one way to say the text, where the old model gave the average of the ways. The noise is a function of the text, so the same text always gives the same audio. The word times change, and he speaks about 3% slower. The network of the pitch also gives the loudness of the highs of the voiced sounds, from 5 to 12 kHz, and the sound follows it, so his vowels have less buzz. aula needs 1.8 times as long to make his speech. aula downloads the new weight file (11.8 MB) one time, and makes the stored speech of this voice again.
