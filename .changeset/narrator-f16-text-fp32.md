---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.2.0's `model.f16-text-fp32.safetensors` (f16 weights with the text side in float32). The engine weight file holds one dtype per tensor; the math stays float32. Durations match the float32 release. Fixes #433.
