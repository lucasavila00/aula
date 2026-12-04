---
"@beff/aula-cli": patch
"@beff/aula": patch
"@beff/aula-method": patch
---

The Lottie file of a chapter has at most one keyframe for each property and each output frame in a run of linear keyframes. Before, a part of a move that the engine compressed to half a frame for each sample kept all of its samples, so a chapter with many moving layers grew about 2 times (and more) above 15 fps.
