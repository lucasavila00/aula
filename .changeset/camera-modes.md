---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Breaking change:** each chapter must have a camera mode: `defineChapter({ heading, metaphor, camera, rows })`. A chapter with no `camera`, or with a `camera` that is not a mode, is an error of `aula check`, and the message lists the modes. To upgrade, add `camera: "push-in"` (or another mode) to each `defineChapter`.

Each camera mode is a slow pulse with a fixed period. It moves the content of the chapter; the chrome (the chapter card and the docked heading) does not move. It starts at rest at the start of the chapter, and it depends only on the time since then: the length of the chapter, the moves and the holds do not change it. The modes are `"push-in"` (scale 1.00 → 1.04 → 1.00 in 48 s), `"drift"` (0.25 units to the right, back, to the left and back in 64 s), `"breathe"` (scale 1.00 → 1.02 → 1.00 in 32 s) and `"off"` (no motion: the same frames as before). The motion is a raised cosine (for `drift`, a half cosine from rest to the first side, then a cosine about the rest), so it starts with no speed and never jumps. Each chapter starts at rest again. `preview`, `export` and the web app draw the same camera.

`aula check` puts the camera at the most of the mode (both sides for `drift`) on the last picture of each chapter. It warns when the camera pushes a text or a shape out of the frame (`layout-camera-frame`) or under the docked heading (`layout-camera-chrome`). The method says how to choose a mode for each chapter (Storyboards 8), and the reviews check the choice.
