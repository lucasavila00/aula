---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The scene stores each animation one time, and the sampler computes each frame from it (#901, step 3). A move, a scale, a fade, a change of colour and a morph of one outline into another are stored as segments with their clocks, not as a key for each frame. A built-in rate function is stored by its name; a rate function of a chapter is stored as a table of its values. Long morphs of many lines and grids of many dots now render in a few seconds and in less memory.
