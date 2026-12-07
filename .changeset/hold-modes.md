---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**Breaking change:** each chapter must have a hold mode: `defineChapter({ heading, metaphor, hold, rows })`. A chapter with no `hold`, or with a `hold` that is not a mode, is an error of `aula check`, and the message lists the modes. To upgrade, add `hold: "push-in"` (or another mode) to each `defineChapter`.

A hold is the time after a move ends and before the next move starts. During a hold, the mode moves the content of the chapter a little, with a camera. The chrome (the chapter card and the docked heading) does not move. The modes are `"push-in"` (4% larger after 6 s), `"drift"` (0.25 units to one side after 6 s, right and then left), `"breathe"` (2.5% larger after 4 s, and back in the same hold) and `"off"` (no motion: the same frames as before). The camera never jumps: it eases back during the next move. `preview`, `export` and the web app draw the same camera.

`aula check` puts the camera at the most of the mode after each move. It warns when the camera pushes a text or a shape out of the frame (`layout-hold-frame`) or under the docked heading (`layout-hold-chrome`). The method says how to choose a mode for each chapter (Storyboards 8), and the reviews check the choice.
