---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The camera modes are about 4 times slower, at the speed of a slow documentary push-in. `"push-in"` goes from scale 1.00 to 1.04 and back in 48 s (was 12 s). `"drift"` goes 0.25 units to each side and back in 64 s (was 16 s). `"breathe"` goes from scale 1.00 to 1.02 and back in 32 s (was 6 s). The amplitudes, the shapes and the safe area do not change, so `aula check` gives the same findings. No change to a project is necessary.
