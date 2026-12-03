---
"@beff/aula-cli": patch
---

The web app no longer clicks for one sample when resuming playback in the middle of a word: each voice's gain now starts at 0 instead of the default 1, so a start time that rounds down for the buffer source and up for `setValueAtTime(0, when)` does not leak a full-level sample.
