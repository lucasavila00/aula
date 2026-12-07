---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Breaking change:** each chapter must have a camera mode: `defineChapter({ heading, metaphor, camera, rows })`. A chapter with no `camera`, or with a `camera` that is not a mode, is an error of `aula check`, and the message lists the modes. To upgrade, add `camera: "push-in"` (or another mode) to each `defineChapter`.

The camera makes one slow motion for each chapter. It moves the content of the chapter; the chrome (the chapter card and the docked heading) does not move. It starts at rest on the first frame of the chapter and ends at the most of its mode on the last frame, for a chapter of any length. The modes are `"push-in"` (from 1.00 to 1.04), `"drift"` (0.25 units to one side: right in odd chapters, left in even chapters), `"breathe"` (2.5% larger at the middle of the chapter, and back at its end) and `"off"` (no motion: the same frames as before). The motion eases only at its ends, and each chapter starts at rest again. The moves and the holds do not change it. `preview`, `export` and the web app draw the same camera.

`aula check` puts the camera at the most of the mode on the last picture of each chapter. It warns when the camera pushes a text or a shape out of the frame (`layout-camera-frame`) or under the docked heading (`layout-camera-chrome`). The method says how to choose a mode for each chapter (Storyboards 8), and the reviews check the choice.
