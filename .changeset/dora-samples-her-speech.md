---
"@beff/aula-cli": patch
---

The voices `aula/dora-pt` and `aula/dora-es` have new models (aula-voice v0.0.4-pt-br and v0.0.5-es-419). Two small networks now make their pitch and their rhythm, as for `aula/george`: each starts from noise and gives one way to say the text, where the old models gave the average of the ways. The noise is a function of the text, so the same text always gives the same audio. The word times change, and both speak about 2% slower. aula downloads the new weight file of each voice that you use (26.0 MB) one time, and makes the stored speech of the two voices again.
