---
"@beff/aula-cli": patch
---

`phonon-tts` is upgraded from 0.8.2 to 0.8.5 (#989), removing the pnpm patch that added its `./raw-threads` export: upstream now exports the thread build, so the player's first Phonon cue uses it with no patch.
