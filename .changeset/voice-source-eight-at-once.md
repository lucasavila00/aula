---
"@beff/aula-cli": patch
"@beff/aula": patch
---

The voice engine makes the harmonics of a voice 8 at a time, and the softmax of its attention in one loop with SIMD. A sentence takes about 14 % less time, with the same sound.
