---
"@beff/aula-cli": patch
---

The narrator's weight file is AVW2: linear weights are stored already MLAS-packed and the three convolutions in im2col layout, so the engine does not re-lay them out when it loads. An old AVW1 file is refused; delete `~/.cache/aula/models/aula-voice/aula-voice.avw` (or the whole model folder) so the next narration remakes it. The pinned size of `aula-voice.avw` grows because packed tensors are float32.
