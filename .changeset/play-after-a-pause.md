---
"@beff/aula-cli": patch
"@beff/aula-voice": patch
---

A seek no longer pauses a sound that starts, so in WebKit the sound does not stay stopped after it. A play waits for the next piece when less than 0.25 seconds of sound is ready.
