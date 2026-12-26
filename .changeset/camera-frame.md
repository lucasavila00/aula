---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A chapter can move the camera to a part of the picture, with the names of Manim. Before, a chapter had only the slow motion of the whole picture.

```ts
s.play(s.camera.autoZoom([valve], { margin: 1 }));
s.play(s.camera.frame.animate.moveTo(pump));
s.play(m.Restore(s.camera.frame));
```

- `s.camera.frame` is the part of the scene that the screen shows. It is only set: it has `moveTo`, `shift`, `scale`, `set({ width })`, `animate` and updaters, and no call that reads it.
- The rules `layout-tiny`, `layout-frame`, `notice-overlap` and `caption-overlap` read the size and the place of a text on the screen. A text has one finding for each view of the camera.
- The facts of a rule have `stage.camera.frame`, `screenBox` and `screenFontSize`.
