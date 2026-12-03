---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.1.3: run 1 at step 300,000 (stage 3, the end of run 1), in place of 0.1.2 (step 200,000). On the validation set, the mel L1 is 4.8% lower, the STFT loss is 3.6% lower, and the pitch error is 5.2% lower. The first narration downloads the new model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/v0.1.3/`. The word times change a little.
