---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.2.11. It is 0.2.10 trained on for 100,000 more steps with a soft edge on its harmonic source: the harmonics above 2.5 kHz do not stop at once, but fall to zero at 5 kHz. The engine makes the same soft edge, and it checks the new setting `source_fade` of the model's `config.json`. The first narration downloads the new model (approximately 34 MB). The word times and the audio change.
