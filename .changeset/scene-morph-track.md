---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A transform of many objects into a path of many points no longer stops `aula preview` with a wasm trap (#861). The scene stores a straight morph as its two end outlines and one number for each frame, and the sampler of the web player and the export makes the outline of each frame. A move of 301 lines into a polyline of 600 points over 6 seconds needed 9.4 GB in the recorder and a scene of 1.1 GB; it now needs about 110 MB and a scene of 11 MB, and a longer move needs about the same. The pictures do not change. The scene format is version 2: the engine and the player of one release agree.
