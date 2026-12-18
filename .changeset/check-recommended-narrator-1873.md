---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` checks the recommended narrator of each video against the catalog and the language of the root: a recommendation is `voice-unknown` or `voice-language` at the `AulaVideo` call when it is not a voice or does not speak the language. `aula check` reports both with no voice loaded, and a voice given with `--voice` is still checked at load. The cue task that times the sound of a cue is named `soundTime`; only the narrators use it, and `aula check` times with the predicted clock.
