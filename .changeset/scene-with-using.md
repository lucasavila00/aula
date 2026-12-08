---
"@beff/aula-cli": patch
---

A render task frees the scene of its chapter with `using`. The sampler of a scene has `[Symbol.dispose]`, so `using` frees it, also after an error (#941).
