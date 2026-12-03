---
"@beff/aula-cli": patch
---

The narrator's audio of each model call ends 200 ms after its last sound. Before, it ended at the last pad token, about 0.75 s after the last sound, so each call ended with about 0.55 s more silence than it needs. aula-voice's token lengths are one token late: the frames of the last sound's token, of the final mark and of the last pad are silent. Now a call of a cue is about 0.55 s shorter, and the words after it start earlier by the same time. The word times inside a call do not change. Refer to issue #531.
