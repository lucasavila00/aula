---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The zoomed camera of Manim (`ZoomedScene`) shows a small part of the picture a second time, larger, and the full picture stays. It is a part of the camera API.

```ts
s.zoomedCamera.frame.moveTo(valve); // put the small frame on the valve
s.activateZooming({ animate: true }); // show the small frame and the zoomed display
s.play(s.zoomedCamera.frame.animate.moveTo(pump)); // the zoomed display now shows the pump
s.play(m.FadeOut(s.zoomedDisplay, s.zoomedCamera.frame)); // remove the two
```

- `s.zoomedCamera.frame` is the small frame: a rectangle around the part. `s.zoomedDisplay` is the zoomed display: a rectangle that shows this part larger. You move and colour them as other objects.
- `s.zoomedCamera.autoZoom(parts)` puts the small frame on one object or a list, with the options of `s.camera.autoZoom`.
- `s.camera.frame.set({ height })` sets the height of the camera frame, as `set({ width })` sets its width.
- The two cannot be in screen space: `s.addFixedInFrameMobjects(s.zoomedDisplay)` is the error `zoomed-display-fixed`.
- The check `picture-too-large` uses the size of a picture in the zoomed display too.
- `m.FadeOut(a, b)` removes two objects that `s.addForegroundMobjects` keeps in front. Before, they came back after the fade.
