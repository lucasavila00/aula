---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.2.12. Its head makes breath and /s/ from a noise in time: sample n of the noise is a hash of n (aula-voice issue #146). Before, it used a fixed table of phases that repeated every 256 frames, and the output of that table was quieter than the model asked for. The engine makes the noise in time when the model's `config.json` has `aperiodic_noise` `"time"`, and the fixed table when it does not have the key. The first narration downloads the new model (approximately 34 MB). The audio changes; the word times can change too.
