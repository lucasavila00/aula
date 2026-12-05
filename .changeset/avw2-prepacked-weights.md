---
"@beff/aula-cli": patch
---

The narrator still ships the same AVW1 weight file (about 21 MB). Packing for matrix products happens at load time in place, so the engine does not keep a second copy of each convolution weight after load. `aula-bench --weights` reports the load time.
