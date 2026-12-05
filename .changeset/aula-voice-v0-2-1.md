---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.2.1. It is the model of 0.2.0 (arm 23, `convnext-src` head) with the same code, trained to step 100,000 instead of 50,000. The sound is better: mel loss 0.2350 to 0.2184, STFT loss 0.7070 to 0.6785. The first narration downloads the new model (approximately 21 MB) into `~/.cache/aula/models/aula-voice/v0.2.1/`. The word times change: the speech is a little faster.
