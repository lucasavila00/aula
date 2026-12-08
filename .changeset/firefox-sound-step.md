---
"@beff/aula-cli": patch
---

The web player has no step in the sound in Firefox when it pauses or jumps to a chapter. Firefox moves the clock of the audio in steps of about 11 ms, so the player now schedules a stop or a fall at least three of these steps after the clock. A voice that can already play falls, and does not stop at full level.
