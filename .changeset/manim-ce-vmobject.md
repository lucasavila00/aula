---
"@beff/aula": minor
---

`m.VMobject(opts)` and the methods of Manim CE's `VMobject` on every Mobject: build a path (`startNewPath`, `addLineTo`, `addCubicBezierCurveTo`, `closePath`, …), set it (`setPointsAsCorners`, `makeSmooth`, `insertNCurves`, …), measure it (`getArcLength`, `getNthCurveFunction`, `getAnchors`, …), and style it (`setStyle`, `matchStyle`, `setCapStyle`, `jointType`, `scale(k, { scaleStroke })`, `family` options). `applyFunction` scales the handles as Manim's `VMobject` does. `setPoints` takes points that are not a whole curve (a new path). The engine component draws the cap style and the joint type.
