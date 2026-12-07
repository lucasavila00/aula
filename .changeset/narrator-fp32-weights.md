---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses the float32 weights of aula-voice 0.2.10 (`model.safetensors`) in place of the f16 file. The audio of the f16 file was far from that of the float32 model, so the narration now sounds as the model sounds on aula-voice's listening page. The first narration downloads the new model (approximately 34 MB in place of 21 MB). The word times and the audio change.
