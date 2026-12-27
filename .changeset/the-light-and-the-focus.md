---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The camera of a chapter has a light and a focus. `s.play(s.camera.autoLight(valve))` keeps the valve as it is and makes the rest of the picture darker (lighter on a light theme). `s.play(s.camera.autoFocus(valve))` keeps the valve sharp and blurs the rest.

- `s.camera.light` and `s.camera.focus` have `set({ area, softEdge, … })` and `animate.set({ … })`. The light has `strength`, and the focus has `blur`.
- `m.Restore(s.camera.light)` ends the light, and `m.Restore(s.camera.focus)` ends the focus. `s.fadeAll()` and the end of the chapter end both.
- `m.Outline(parts, { buff })` is the outline of one or more parts as one shape.
- A thing on the screen (`s.addFixedInFrameMobjects`) is now always over the things in the world.
