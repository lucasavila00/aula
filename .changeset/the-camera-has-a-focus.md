---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

The camera of a chapter has a focus. `s.play(s.camera.autoFocus(valve))` keeps the valve sharp, and the rest of the picture is blurred.

- `s.camera.focus` has `set({ area, softEdge, blur })` and `animate.set({ … })`, as the light.
- `m.Restore(s.camera.focus)` ends the focus. `s.fadeAll()` and the end of the chapter end it too.
- `RULES.md` says when to use the focus: only when the rest has no text that the viewer must read.
