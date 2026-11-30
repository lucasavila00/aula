---
"@beff/aula": minor
---

`m` has more of Manim CE's transforms, methods and mobjects, with Manim's names, arguments and defaults:

- `m.TransformFromCopy(source, target)`.
- `mob.generateTarget()`, `mob.target` and `m.MoveToTarget(mob)`; `mob.saveState()`, `mob.restore()` and `m.Restore(mob)`.
- `mob.center()`, `mob.setX(x, direction?)`, `mob.setY(y, direction?)`, `mob.getCorner(direction)` and `mob.getEdgeCenter(direction)`. They chain on `.animate`.
- `mob.getVector()`, `mob.getLength()`, `mob.getAngle()` and `mob.getUnitVector()` (on every Mobject; in Manim they are on `Line`).
- `mob.removeUpdater(f)`.
- `mob.getPoints()`, `mob.setPoints(points)` and `mob.setPointsSmoothly(points)`. The style stays.
- `mob.addTip({ tipLength, tipWidth, atStart })`. A tip at the end makes the Mobject an arrow for the arrow checks.
- `m.Brace(mob, direction, { buff })`, with `getTip`, `getDirection`, `putAtTip`, `getText` and `getTex`.
- `m.DecimalNumber` and `m.Integer`, with `setValue`, `getValue` and `incrementValue`. The digits use the house font.
- `m.NumberLine` (`n2p`, `p2n`, ticks, numbers and tip) and `m.Axes` (`c2p`, `p2c`, `plot`, `getAxisLabels`).

Docs: `docs/agents/api.md` lists them and their differences from Manim CE.

Migration for the names that an earlier change removed:

- `m.SmoothCurve(points)` → `mob.setPointsSmoothly(points)`, for example `m.Line().setPointsSmoothly(points)`.
- `m.CurveThrough(start, h1, h2, end, through)` → `m.CubicBezier(start, h1, h2, end)`.
- `m.TippedLine(…)` → `m.Line(…).addTip()`.
- `a.takePath(b)` → `a.setPoints(b.getPoints())`.
- `named` stays removed: it only named an object in lint messages.

WIT: `brace` takes a `buff`. The `mobject` resource has `remove-updater`, `generate-target`, `target`, `set-target`, `save-state`, `restore`, `get-value`, `set-value`, `get-points`, `set-points`, `set-points-smoothly` and `add-tip`. New functions: `transform-from-copy`, `move-to-target`, `restore`, `decimal-number` and `number-line`.
