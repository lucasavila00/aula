---
"@beff/aula-cli": patch
---

**Before:** George (`aula/george`, aula-voice v0.0.27-george) could say a sentence with another melody than his model. The file of the voice rounds the weights, so some sounds get one frame (12.5 ms) more or less. After such a sound, the rest of the sentence had other noise, and so another melody.

**Now:** George is [aula-voice v0.0.28-george](https://github.com/lucasavila00/aula-voice/releases/tag/v0.0.28-george). Each sound has its own noise, so a change of one sound does not change the melody of the rest. The new file is also nearer to the model, and it has nearly the same size (29.9 MB).

The melody of a voice of aula comes from this noise. So each sentence of George, Jorge and Dora gets another melody, of the same kind. The lengths of the sounds of Jorge and Dora stay. aula makes the speech of George again one time. It keeps the speech of Jorge and Dora that it already made, because their versions stay.
