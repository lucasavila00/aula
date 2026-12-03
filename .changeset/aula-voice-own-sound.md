---
"@beff/aula-cli": patch
---

The narrator model (aula-voice vNEXT, TO PIN) learned durations that put each token on its own sound (aula-voice issue #81). So aula reads them as they are: each phoneme gets the frames of its own token. The one-token shift of the word times and the `FIRST` frames of #530 are gone. The audio of each call still ends 200 ms after its last sound: the last pad of the new model holds the silence after the call. Fixes issue #531.
