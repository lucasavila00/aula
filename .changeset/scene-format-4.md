---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The scene stores `Create`, `Uncreate`, `Write`, `Unwrite`, `DrawBorderThenFill`, `ShowPassingFlash`, `Circumscribe`, `Flash` and `MoveAlongPath` one time, and the sampler computes each frame from them (#901, step 4). A long `Create` of a large curve, and a `Write` or a morph of a long text, now render in a few seconds and in less memory. A text that morphs into a text whose letters have fewer contours is stored as a morph, not as a look for each frame.

An `alwaysRedraw` keeps its objects from frame to frame, and frees the objects that its function made after each frame (#901, step 5). A long `alwaysRedraw` of a large curve now ends with the error of the recording limit in a few seconds, and does not fill the memory. An object that the function of `alwaysRedraw` made is for one frame only: a later use of it is an error. `become` with an object of the same shape keeps the members of the object, as in Manim.
