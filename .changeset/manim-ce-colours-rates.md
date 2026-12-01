---
"@beff/aula": minor
---

`m` has Manim CE's constants, colours, rate functions and helpers:

- The CE palette (`m.BLUE`, `m.GREY_B`, `m.PURE_RED`, …) and the colour modules `m.AS2700`, `m.BS381`, `m.DVIPSNAMES`, `m.SVGNAMES`, `m.X11` and `m.XKCD`, as `"#RRGGBB"` strings. `m.ManimColor`, `m.HSV`, `m.RGBA`, `m.RandomColorGenerator` and the colour functions (`interpolateColor`, `colorGradient`, `averageColor`, …).
- **Changed:** `m.YELLOW` is Manim's `YELLOW` (`#F7D96F`), not `#FFFF00`. `m.PURE_YELLOW` is `#FFFF00`, and it is the default colour of `Indicate`, `Flash`, `Circumscribe` and `SurroundingRectangle`, as in Manim. For the old colour, use `m.PURE_YELLOW`.
- The rate functions `smoothstep`, `smootherstep`, `smoothererstep`, `runningStart`, `notQuiteThere`, `wiggle`, `squishRateFunc`, `lingering` and `exponentialDecay`. `smooth`, `rushInto`, `rushFrom` and `thereAndBack` take `inflection`, and `thereAndBackWithPause` takes `pauseRatio`.
- The constants of `manim.constants` (`DEFAULT_STROKE_WIDTH`, `X_AXIS`, the font weights, `LineJointType`, `CapStyleType`, …).
- The helpers of `bezier`, `paths`, `simple_functions` and the 2D part of `space_ops`.
