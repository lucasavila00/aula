---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator engine makes only the aperiodic noise in time of aula-voice v0.2.12. It no longer has the fixed noise table of the releases before v0.2.12, so the audio of those models would be wrong. The engine ignores the key `aperiodic_noise` of the model's `config.json`: v0.2.12 has it, and later exports of aula-voice do not. The audio of v0.2.12 does not change.
