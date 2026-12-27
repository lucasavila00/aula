---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A window can show a part of the picture larger, next to the full picture, with the names of Manim's `ZoomedScene`.

```ts
s.zoomedCamera.frame.moveTo(valve);
s.activateZooming({ animate: true });
s.play(s.zoomedCamera.frame.animate.moveTo(pump));
s.play(m.FadeOut(s.zoomedDisplay, s.zoomedCamera.frame));
```

- `s.zoomedCamera.frame` is the small frame on the part, and `s.zoomedDisplay` is the window. They are ordinary objects.
- The window in `s.addFixedInFrameMobjects` is the error `window-fixed`.
- `picture-too-large` reads the size of a picture in the window too.
- `m.FadeOut` of two or more objects that `s.addForegroundMobjects` keeps in front removes them. Before, they came back after the fade.
