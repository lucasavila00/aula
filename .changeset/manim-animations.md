---
"@beff/aula": minor
---

Animations match Manim CE:

- `m.FadeIn(...mobjects, opts)` and `m.FadeOut(...mobjects, opts)` take one or more mobjects. Several mobjects fade as one group.
- `m.Indicate(mob, { scaleFactor, color })`.
- `m.Flash(pointOrMobject, { lineLength, numLines, flashRadius, lineStrokeWidth, color, timeWidth })` takes a mobject too (its center).
- `m.Circumscribe(mob, shape, { fadeIn, fadeOut, timeWidth, buff, color, strokeWidth })`: `shape` is `m.Rectangle` or `m.Circle`, also as the `shape` option.
- `s.play(..., { rateFunc, lagRatio })` sets the rate function and the lag ratio of every animation of the play.
- Removing a group from the stage (`s.remove`, and the end of `FadeOut` and `Uncreate`) also removes its members that are on the stage alone, as in Manim CE.

Behaviour changes:

- Default run times are Manim CE's: `Write` plays for 1 second, or 2 seconds when the mobject has 15 or more parts with points. `DrawBorderThenFill` and `Wiggle` play for 2 seconds. Give `{ runTime: 1 }` to keep the old time.
- The lag of `Write` is Manim CE's `min(4 / max(1, n), 0.2)` for `n` parts, not `min(4 / (n + 1), 0.2)`. Give `lagRatio` to keep the old lag.
- `Flash`'s lines start at `flashRadius` and go out by `lineLength`, and the default `flashRadius` is 0.1, as in Manim CE. Before, `flashRadius` (default 0.3) was the outer end of each line. To keep the old lines, give `flashRadius: r - lineLength`, where `r` is the old radius.
- `Circumscribe` is a flash that passes around the shape, as in Manim CE. Before, it drew the rectangle and then undrew it. To draw the old one, play `m.Succession(m.Create(frame), m.Uncreate(frame))` with `frame = m.SurroundingRectangle(mob)`.
- `Wiggle` uses the `smooth` rate function, as in Manim CE. Give `{ rateFunc: m.linear }` to keep the old motion.
