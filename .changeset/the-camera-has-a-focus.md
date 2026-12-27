---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

The camera of a chapter has a focus. `s.play(s.camera.autoFocus(valve))` keeps the valve sharp, and the rest of the picture is blurred.

- `s.camera.focus` has `set({ area, softEdge, blur })` and `animate.set({ … })`, as the light.
- `m.Restore(s.camera.focus)` ends the focus. `s.fadeAll()` and the end of the chapter end it too.
- The music is 6 dB lower while the camera has a focus, as with a light. The two together count one time.
- `RULES.md` says when to use the focus: in a photo or a drawing whose rest has no text.
