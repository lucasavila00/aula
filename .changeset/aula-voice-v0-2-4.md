---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.2.4. It is the same model as 0.2.2, trained to step 250,000 instead of 150,000. The spectrum of the speech is cleaner: the mel loss goes from 0.2046 to 0.1921, and the STFT loss goes from 0.6538 to 0.6308. The first narration downloads the new model (approximately 21 MB). The word times change: the speech is a little faster.
