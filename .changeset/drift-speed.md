---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The camera mode `"drift"` moves 0.11 units to each side (was 0.25), in the same 64 s. Its speed is now that of `"push-in"`: at most 0.011 units a second (1.5 px a second at 1080p). Each mode moves the content, on average, at most 0.0115 units a second: a pan moves every point, a zoom moves the edges most. The safe area does not change, so `aula check` gives the same findings.
