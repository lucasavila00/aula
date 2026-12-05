---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.2.2. It is the model of 0.2.1, trained to step 150,000 instead of 100,000. The training data now has short clips too (aula-voice#111), so the narrator reads short texts better, for example a heading of one word. The first narration downloads the new model (approximately 21 MB) into `~/.cache/aula/models/aula-voice/v0.2.2/`. The word times change: the speech is a little slower.
