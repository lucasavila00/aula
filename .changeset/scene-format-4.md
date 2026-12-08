---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The scene stores `Create`, `Uncreate`, `Write`, `Unwrite`, `DrawBorderThenFill`, `ShowPassingFlash`, `Circumscribe`, `Flash` and `MoveAlongPath` one time, and the sampler computes each frame from them (#901, step 4). A long `Create` of a large curve, and a `Write` or a morph of a long text, now render in a few seconds and in less memory. A text that morphs into a text whose letters have fewer contours is stored as a morph, not as a look for each frame.
