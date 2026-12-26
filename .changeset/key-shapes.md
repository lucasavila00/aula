---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

A shape that code draws again (`m.alwaysRedraw`, `addUpdater`) moves smoothly on a screen of any rate. `aula build` runs the function 240 times each second and not 60. The scene keeps the shapes that the movement needs, each at most 0.1 pixels from the shape that the code drew. Before, the scene kept one shape for each 1/60 second.

- An arrow or a label that follows a straight move takes two shapes in the scene, for a move of any length.
- A curve that changes for 8 seconds takes about a quarter of the bytes. A curve that changes a lot in 2 seconds takes about 30% more.
- A play with such a function takes more time to build.
- The hint of `limit-scene` and `heavy-object` for such a curve names the step of the plot, as `xRange: [0, 6, 0.05]`.
