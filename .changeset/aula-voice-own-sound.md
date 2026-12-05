---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.2.0 (run 6, arm 23, `convnext-src` head at step 50,000) on float32 weights. The model learned durations on each token's own sound (aula-voice#81), so aula drops the one-token shift and `FIRST` of #530. Each call still ends 200 ms after its last sound: the last pad holds the silence after the call. Fixes #531. The first narration downloads the new model (approximately 36 MB) into `~/.cache/aula/models/aula-voice/v0.2.0/`. The word times change.
