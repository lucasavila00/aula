---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator engine makes only the aperiodic noise in time of aula-voice v0.2.12. It no longer has the fixed noise table of the releases before v0.2.12, so it does not load those models. The model's `config.json` must have `aperiodic_noise` `"time"`; the engine checks it as it checks its other settings. The audio of v0.2.12 does not change.
