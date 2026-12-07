---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator checks the model's settings when it loads the model. The engine has the settings of the aula-voice model as constants (for example the harmonic limit and the window size). Each one must be in the model's `config.json` with the same value. If a value is different or missing, the load fails, and the error gives the key, the value in `config.json` and the value in the engine. The engine's weight file now keeps these settings, so its name changes and aula makes it again on first use.
