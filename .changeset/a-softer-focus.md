---
"@beff/aula": minor
"@beff/aula-method": patch
"@beff/aula-cli": minor
---

The focus of the camera is softer and slower, and no pixels show while it comes and goes.

- The start value of `blur` in `s.camera.focus` is 0.5. It was 1. The range stays 0 to 1.
- A change of the focus takes 1.5 seconds when the play has no `runTime`. It took 1 second. This is for `s.camera.autoFocus`, `s.camera.focus.animate` and `m.Restore(s.camera.focus)`. The light did not change.
- A weak blur is made on a copy of the picture with 960 × 540 pixels. The copy had 480 × 270 pixels, and its pixels showed at the start and at the end of the change.
