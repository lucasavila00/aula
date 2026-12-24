---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The engine shapes the words of the captions one time, and the player draws a caption from that data in the sampler (8 KB more after gzip), with no font. The worker that draws the frames no longer loads the engine for a caption. The captions look the same.
