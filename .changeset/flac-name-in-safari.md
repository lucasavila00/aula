---
"@beff/aula-cli": patch
"@beff/aula-voice": patch
---

The player gives its sound to the browser with the type `fLaC`, the registered name of the codec, and not `flac`. Safari refuses `flac`, so each video stopped there with the error "NotSupportedError: The operation is not supported."
