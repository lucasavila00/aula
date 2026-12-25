---
"@beff/aula-cli": patch
---

The voice `aula/george` has new weights (aula-voice v0.0.6-george). It learned to move its vowels fast from one to the next, so the voice engine has no rule for it: the setting `envelope_movement` of a voice model is gone. aula downloads the new weight file (20.3 MB) one time, and makes the stored speech of this voice again.
