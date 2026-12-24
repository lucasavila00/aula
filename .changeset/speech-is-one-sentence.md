---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The stored speech is now one sentence with no pause in it, and its name is a hash of the voice, the cache number of the voice, the language and the text of the sentence. The engine adds the pauses when it puts the sentences of a cue together. So a change of a pause, of one other sentence, of the order of the chapters or of the version of aula makes no speech again: not in aula-cloud (`aula-speech/<hash>`), not in the player, and not in `aula export`, which now keeps its speech in the `aula-speech/` folder of the asset cache.

The metadata of `aula build` has the sentences of each cue, the narration language and the cache number of each pre-narrator, and the host data has `speechFolder`. `@beff/aula` no longer exports the type `VoicePins`.
