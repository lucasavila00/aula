---
"@beff/aula-cli": patch
---

The voice `aula/george` has a new model (aula-voice v0.0.13-george), and it sounds clearer. The part that makes the sound learned from the public critics of Vocos and BigVGAN v2. Two small networks make his pitch and his rhythm: each starts from noise and gives one way to say the text, where the old model gave the average of the ways. The noise is a function of the text, so the same text always gives the same audio. The word times change, and he speaks about 3% slower. His settings have a temporary equalizer: in the voiced sounds, it lowers the bands from 5.6 to 6.05 kHz and from 7.7 to 9.4 kHz. It uses the new list `voiced_filters` of `eq`, which the engine applies only in the voiced frames. aula needs 1.8 times as long to make his speech. aula downloads the new weight file (11.8 MB) one time, and makes the stored speech of this voice again.
