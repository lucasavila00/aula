---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.1.2: run 1 at step 200,000 (stage 2), in place of 0.1.1 (step 100,000). On the validation set, the mel L1 is 8.5% lower, the STFT loss is 7.6% lower, and the pitch error is 9% lower. The first narration downloads the new model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/v0.1.2/`. The word times change a little.
