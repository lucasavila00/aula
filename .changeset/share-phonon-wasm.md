---
"@beff/aula-cli": patch
---

The package no longer ships copies of the two phonon-tts wasm files (10.4 MB) or of the phonon-tts licenses: `aula web` and `aula site` read the wasm files from the installed `phonon-tts` dependency.
