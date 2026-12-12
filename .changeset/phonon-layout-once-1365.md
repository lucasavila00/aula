---
"@beff/aula-narration": patch
"@beff/aula-video": patch
"@beff/aula-cli": patch
---

A Phonon cue computes aula-voice's layout once (#1365): `tryTime`, `time` and `speak` of a cue share one kept speech, a Phonon timing carries the aula-voice clock of its cue as its reference, and the project's voice is clocked before aula-voice so the aula lookup enqueues no separate cue.
