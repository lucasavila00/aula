---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The focus of the camera changes with a softer curve and has a weaker blur. When the play has no `rateFunc`, a change of the focus follows `easeInOutSine` (before: `smooth`). This is for `s.camera.autoFocus`, `s.camera.focus.animate` and `m.Restore(s.camera.focus)`. The start value of `blur` is 0.35 (before: 0.5).
