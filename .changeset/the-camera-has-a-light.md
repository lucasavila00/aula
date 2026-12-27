---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

The camera of a chapter has a light. `s.play(s.camera.autoLight(valve))` keeps the valve as it is, and the rest of the picture gets darker (lighter on a light theme).

- `s.camera.light` has `set({ area, softEdge, strength })` and `animate.set({ … })`.
- `m.Restore(s.camera.light)` ends the light. `s.fadeAll()` and the end of the chapter end it too.
- `m.Outline(...parts, { buff })` is the outline of one or more parts as one shape.
- A thing on the screen (`s.addFixedInFrameMobjects`) is now always over the things in the world.
- `RULES.md` says when to use the light, the active colour and the camera move. The new check `unlit-text` warns when the narrator says a text that is on the screen and not lit. A rule reads this as `lit` of a text.
