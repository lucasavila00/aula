# API

This page is for the agent that writes chapters and kits.

A chapter and a kit import one namespace object, `m`, from `@beff/aula`: `import { m } from "@beff/aula"`. Everything Manim is `m.<ManimName>`, like Vitest's `vi`. The types are on `m` too: `m.Mobject`, `m.Animation`, `m.Point`, `m.Color`, `m.Theme`.

## Calls

Classes keep their Manim names. Snake_case names become camelCase.

- Call classes without `new`.
- Positional arguments keep Manim's order.
- Keyword arguments go in one last object, with Manim's names in camelCase.
- An omitted argument has Manim's default.

```ts
const circle = m.Circle({ radius: 1 }).setFill(m.YELLOW, { opacity: 0.5 });
const label = m.Text("cash", { fontSize: 24, color: m.WHITE }).nextTo(circle, m.UP, { buff: 0.1 });
const arrow = m.Arrow([-2, 0], [2, 0], { buff: 0 });
const group = m.VGroup(circle, label).toEdge(m.LEFT, { buff: m.MED_LARGE_BUFF });
const animations = [m.FadeIn(group, { shift: m.UP }), m.GrowArrow(arrow)];
```

## Points

A point has two numbers: `[x, y]`. JavaScript has no operators for arrays, so `m.add`, `m.sub`, `m.mul`, `m.norm` and `m.lerp` are functions.

```ts
const a: m.Point = [1, 2];
const b = m.add(a, m.mul(m.RIGHT, 3)); // [4, 2]
const middle = m.lerp(a, b, 0.5); // [2.5, 2]
const length = m.norm(m.sub(b, a)); // 3
```

## `animate`, updaters and trackers

`mob.animate`, `mob.width`, `mob.height` and `mob.submobjects` work as in Manim. `addUpdater`, `removeUpdater`, `ValueTracker` and `alwaysRedraw` work as in Manim. `removeUpdater(f)` removes the updater `f` from this node only.

Each node of the picture has one `m.Mobject`, so `===` compares nodes: `group.submobjects[0] === circle` is true when `circle` is the first submobject of `group`. A copy is a new node. As in Manim, `group[i]` is submobject `i` (a negative `i` counts from the end; out of range, it is undefined), `group.length` is the number of submobjects, and `for (const mob of group)` goes through the submobjects.

`mob.animate` chains the methods of a mobject that return the mobject. They change a copy, and the animation morphs `mob` into the copy:

- Position: `shift`, `moveTo`, `nextTo`, `toEdge`, `toCorner`, `alignTo`, `rotate`, `putStartAndEndOn`, `arrange`, `arrangeInGrid`.
- Size: `scale`, `stretch`, `scaleToFitWidth`, `scaleToFitHeight`, `stretchToFitWidth`, `stretchToFitHeight`, `fitWidth`, `replace`.
- Style: `setColor`, `setFill`, `setStroke`, `setOpacity`, `fade`.
- Shape: `become`, `becomePointsOf`, `applyFunction`.

There is no `setWidth` or `setHeight`: set `mob.width = 3` (Manim's setter, `scaleToFitWidth`), or use `scaleToFitWidth` or `stretchToFitWidth`, and the same for the height. A method that returns a value, such as `getCenter()`, is not in the type of the builder. `tsc` finds a method that the builder does not have. At run time, a method that the mobject does not have is an error: `… is not a function`.

`mob.animate({ rateFunc, lagRatio, pathArc, runTime })` sets the options of the animation, then chains the methods. The rate function is `smooth` by default. Refer to [Run times](#run-times). `tracker.animate` has only `setValue(value)` and `incrementValue(delta)`, and `tracker.animate({ rateFunc })` sets the options first, as `mob.animate` does.

```ts
const dot = m.Dot([0, 0]);
const move = dot.animate.shift(m.RIGHT).setColor(m.YELLOW);
const slide = dot.animate({ rateFunc: m.linear }).shift(m.UP);
const level = m.ValueTracker(0);
const bar = m.alwaysRedraw(() => m.Rectangle({ width: 0.4, height: 0.1 + level.getValue() }));
const grow = level.animate.setValue(2);
const steady = level.animate({ rateFunc: m.linear }).incrementValue(1);
```

`m.settle(...animations)` plays animations to their end at once, off stage. Use it to set up a state with the same code as a move. It is not in Manim.

```ts
const box = m.Square({ sideLength: 1 });
m.settle(box.animate.moveTo([2, 0]));
```

## Targets and saved states

`generateTarget()`, `target`, `m.MoveToTarget`, `saveState()`, `restore()` and `m.Restore` work as in Manim. `generateTarget()` returns the target. Reading `target` before `generateTarget()` is an error. `m.TransformFromCopy(a, b)` morphs a copy of `a` into `b` and adds `b`; `a` stays.

```ts
const dot = m.Dot();
dot.saveState();
dot.generateTarget();
dot.target.shift(m.RIGHT).scale(2);
const grow = m.MoveToTarget(dot);
const back = m.Restore(dot);
```

## Placing, points and tips

- `center()`, `setX(x, direction?)`, `setY(y, direction?)`, `getCorner(m.UR)` and `getEdgeCenter(m.UP)` work as in Manim.
- `getStart()`, `getEnd()`, `getVector()`, `getLength()`, `getAngle()` and `getUnitVector()` are on every Mobject. In Manim the last four are on `Line`. They use the start and the end of the own path (an arrow: its tip).
- `getPoints()` gives the own control points, four for each curve: `[anchor, handle, handle, anchor]` (Manim `points`). `setPoints(points)` sets them, and `setPointsSmoothly(points)` sets a smooth curve through the points. The style stays. A curve that does not start where the last one ended starts a new subpath.
- `m.CubicBezier(startAnchor, startHandle, endHandle, endAnchor)` is one cubic curve, as in Manim.
- `addTip({ tipLength, tipWidth, atStart })` adds a filled triangle tip in the stroke colour, and shortens the path to the base of the tip (Manim `add_tip`; 0.35 by default). A tip at the end makes the Mobject an arrow for the arrow checks.

```ts
const curve = m.Line().setPointsSmoothly([[-2, 0], [0, 1], [2, 0]]).addTip();
const copy = m.Line().setPoints(curve.getPoints());
```

## Braces, numbers and graphs

- `m.Brace(mob, direction, { buff })` (`buff` 0.2) has `getTip()`, `getDirection()`, `putAtTip(mob, { useNextTo, buff })`, `getText(...strings)` (a `Tex`) and `getTex(...strings)` (a `MathTex`), as in Manim.
- `m.DecimalNumber(number, opts)` and `m.Integer(number, opts)` take `numDecimalPlaces`, `includeSign`, `groupWithCommas`, `unit`, `edgeToFix`, `fontSize` and `color`. `setValue`, `getValue` and `incrementValue` work as in Manim, also in an updater and in `.animate`. The submobjects are the glyphs.
- `m.NumberLine(opts)` takes `xRange`, `length`, `unitSize`, `includeTicks`, `tickSize`, `numbersWithElongatedTicks`, `longerTickMultiple`, `excludeOriginTick`, `rotation`, `strokeWidth`, `color`, `includeTip`, `tipWidth`, `tipHeight`, `includeNumbers`, `fontSize`, `labelDirection`, `lineToNumberBuff`, `decimalNumberConfig` (`numDecimalPlaces` only), `numbersToExclude` and `numbersToInclude`. It has `n2p`, `p2n`, `numberToPoint`, `pointToNumber`, `getUnitSize`, `ticks`, `numbers` and `tip`.
- `m.Axes(opts)` takes `xRange`, `yRange`, `xLength`, `yLength`, `axisConfig`, `xAxisConfig`, `yAxisConfig` and `tips`. It has `xAxis`, `yAxis`, `c2p`, `p2c`, `coordsToPoint`, `pointToCoords`, `getOrigin`, `plot(f, { xRange, color, strokeWidth })`, `getXAxisLabel`, `getYAxisLabel` and `getAxisLabels`.

```ts
const axes = m.Axes({ xRange: [0, 10, 1], yRange: [0, 100, 10], xLength: 8, yLength: 4 });
const graph = axes.plot((x) => x * x, { color: m.YELLOW });
const labels = axes.getAxisLabels("t", "d");
const value = m.DecimalNumber(0, { numDecimalPlaces: 1 }).nextTo(axes, m.UP);
value.addUpdater((d) => d.setValue(axes.p2c(graph.getEnd())[1]));
const width = m.Brace(axes.xAxis, m.DOWN).getText("time");
```

## Shapes and layout

Every shape takes Manim's style options with its geometry options: `color` (the fill and stroke colour), then `fillColor`, `fillOpacity`, `strokeColor`, `strokeWidth` and `strokeOpacity`. A shape with no style options has a white stroke of width 4 and no fill; `Dot` and `AnnularSector` have a white fill and no stroke.

- `m.Line(start, end, { buff, pathArc })`: `buff` cuts a gap from both ends. `pathArc` bends the line into an arc of that angle, counter-clockwise for a positive angle.
- `m.Arc({ radius, startAngle, angle, arcCenter })`.
- `m.Text(text, { t2c })`: each key is a substring, and every match takes its colour. A key `"[start:end]"` is a slice of the text, spaces included. Where two keys overlap, the later key wins.
- `nextTo(mobjectOrPoint, direction, { buff, alignedEdge })`: with `alignedEdge`, the two edges in that direction line up.
- `arrange(direction, { buff, center, alignedEdge })`: `center` (true) moves the group to the origin, as in Manim. Give `center: false` to keep the first submobject where it is.
- `arrangeInGrid({ rows, cols, buff })`: a missing count fits all the submobjects. With neither, the grid is about square. Too few cells is an error.
- `alignTo(mobjectOrPoint, direction)`: the edge in `direction` lines up with the same edge of the mobject, or with the point.

```ts
const card = m.RoundedRectangle({ width: 3, height: 2, color: m.YELLOW, fillOpacity: 0.2 });
const bent = m.Line(m.LEFT, m.RIGHT, { pathArc: m.PI / 3, buff: 0.1, strokeWidth: 2 });
const list = m.VGroup(m.Text("cash"), m.Text("loans"), m.Text("bonds")).arrange(m.DOWN, { alignedEdge: m.LEFT });
const sum = m.Text("assets = loans + cash", { t2c: { loans: m.YELLOW } });
card.width = 4;
```

## Fades and groups

Every animation takes Manim's options: `rateFunc`, `lagRatio`, `runTime`, `reverseRateFunction`, `name`, `remover`, `suspendMobjectUpdating` and `introducer`. `lagRatio` staggers the parts of the mobject. In a fade, a transform and `.animate`, the default 0 moves all the parts together. Refer to [Run times](#run-times) for `runTime`.

| Call | Options |
| --- | --- |
| `m.FadeIn(...mobs, opts)` | One or more mobjects. Several mobjects fade in as one group. `shift`: a vector. The mobject starts at its place minus `shift`, and moves to its place. `scale`: the size at the start, as a factor. The rate function is `smooth` by default. |
| `m.FadeOut(...mobs, opts)` | One or more mobjects. Several mobjects fade out as one group. `shift`: a vector. The mobject moves by `shift` while it fades. `scale`: the size at the end, as a factor. `targetPosition`: a point. The mobject moves its center to the point while it fades. At the end, the mobject is off the stage. |
| `m.LaggedStart(...animations, opts)` | `lagRatio`: each animation starts when the one before it is this fraction done. The default is 0.05, as in Manim. `rateFunc`: the rate of the whole group. The default is `linear`. |
| `m.AnimationGroup(...animations, opts)` | As `LaggedStart`, with `lagRatio` 0 by default: all together. |

`m.Unwrite(mob, { reverse })` is `m.Write` backwards: the rate function runs from 1 to 0, and at the end the mobject is off the stage. With `reverse: true` (the default) the last part goes first. `reverse: false` starts at the first part.

### Rate functions

A rate function is a function `(t: number) => number`, as in Manim CE: it changes the linear progress `t` (0 to 1) into the eased progress. Give a built-in one, such as `m.smooth` or `m.easeOutBounce`, or your own function, to `rateFunc` or `setRateFunc`. The built-in ones are Manim's `rate_functions`, in camelCase: `linear`, `smooth`, `rushInto`, `rushFrom`, `slowInto`, `doubleSmooth`, `thereAndBack`, `thereAndBackWithPause`, and the `ease*` family (`easeInSine` … `easeInOutBounce`: `In`, `Out` and `InOut` of `Sine`, `Quad`, `Cubic`, `Quart`, `Quint`, `Expo`, `Circ`, `Back`, `Elastic` and `Bounce`). A function that throws, or that returns a value that is not a finite number, is an error at the line of the play.

```ts
const drop = ball.animate({ rateFunc: m.easeOutBounce }).shift(m.mul(m.DOWN, 3));
const halfway = m.Indicate(label).setRateFunc((t) => m.thereAndBack(t) / 2);
const erase = m.Unwrite(title);
```

```ts
const enter = m.FadeIn(label, { shift: m.UP, scale: 0.5 });
const both = m.FadeIn(circle, square, { shift: m.UP });
const leave = m.FadeOut(coin, { targetPosition: [3, -2] });
const cascade = m.LaggedStart(...bars.map((b) => m.GrowFromEdge(b, m.DOWN)), { lagRatio: 0.2 });
```

## Emphasis

The options and defaults are Manim CE's. The default colour is Manim's `PURE_YELLOW` (`#FFFF00`).

| Call | Options |
| --- | --- |
| `m.Indicate(mob, opts)` | `scaleFactor` (1.2) and `color`: the mobject grows by `scaleFactor` and takes `color`, then goes back. The rate function is `thereAndBack`. |
| `m.Flash(pointOrMob, opts)` | A point, or a mobject (its center). `numLines` (12) lines go out from the center. Each line starts at `flashRadius` (0.1) and is `lineLength` (0.2) long. `lineStrokeWidth` (3), `color`, `timeWidth` (1): the length of the flash that passes along each line, as a fraction of the line. |
| `m.Circumscribe(mob, shape, opts)` | `shape` is `m.Rectangle` (the default) or `m.Circle`. It can also be the `shape` option. By default, a flash of `timeWidth` (0.3) passes around the shape. `fadeIn: true` fades the shape in, else it is drawn. `fadeOut: true` fades the shape out, else it is undrawn. Each takes half the run time. `buff` (`m.SMALL_BUFF`), `color`, `strokeWidth` (4). |
| `m.Wiggle(mob, opts)` | The mobject grows by `scaleValue` (1.1) and rocks `nWiggles` (6) times by `rotationAngle` (0.01 turns), then settles back. `scaleAboutPoint` and `rotateAboutPoint` are the center by default. 2 seconds. |
| `m.FocusOn(pointOrMob, opts)` | A dot that covers the frame shrinks onto the point. `opacity` (0.2), `color` (Manim's `GREY`). 2 seconds. |
| `m.ShowPassingFlash(mob, opts)` | A part of each path, `timeWidth` (0.1) long, passes along it. Then the mobject is removed. `m.ShowPassingFlashWithThinningStrokeWidth(mob, { nSegments, timeWidth })` adds thinner copies to the tail. |
| `m.ApplyWave(mob, opts)` | A wave passes from left to right: `direction` (`m.UP`), `amplitude` (0.2), `waveFunc` (`m.smooth`), `timeWidth` (1), `ripples` (1). 2 seconds. |
| `m.Blink(mob, opts)` | `blinks` (1) times visible for `timeOn` (0.5) seconds and hidden for `timeOff` (0.5). `hideAtEnd` (false). |

```ts
const look = m.Indicate(total, { scaleFactor: 1.5 });
const burst = m.Flash(coin, { flashRadius: 0.3 });
const ring = m.Circumscribe(label, m.Circle, { fadeOut: true });
```

`s.fadeAll({ keep })` fades out each object on the stage, except the docked heading and the objects in `keep` (a mobject or an array of mobjects). The fade takes 0.5 seconds and advances the clock by 0.5 seconds. When no object leaves, it takes no time. `keep` is its only option.

## More animations

All of Manim CE's animations are in `m`, with Manim's arguments and defaults:

| Kind | Calls |
| --- | --- |
| Transforms | `Transform(mob, target, { pathArc, pathFunc, pathArcCenters, replaceMobjectWithTargetInScene })`, `ClockwiseTransform`, `CounterclockwiseTransform`, `FadeTransform(mob, target, { stretch, dimToMatch })`, `FadeTransformPieces`, `TransformAnimations(startAnim, endAnim)` |
| Methods and functions | `ApplyMethod(mob.shift, m.UP)`, `ApplyFunction(f, mob)`, `ApplyPointwiseFunction(f, mob)` (3 seconds), `ApplyPointwiseFunctionToCenter`, `ApplyMatrix(matrix, mob, { aboutPoint })`, `ApplyComplexFunction(f, mob)`, `FadeToColor(mob, color)`, `ScaleInPlace(mob, k)`, `ShrinkToCenter(mob)`, `CyclicReplace(...mobs)`, `Swap(a, b)` |
| Growing | `GrowFromPoint`, `GrowFromCenter`, `GrowFromEdge`, `GrowArrow` with `pointColor`, and `SpinInFromNothing(mob, { angle })` |
| Creation | `Create`, `Uncreate`, `DrawBorderThenFill(mob, { strokeWidth, strokeColor })`, `Write(mob, { reverse })`, `Unwrite`, `ShowPartial`, `ShowIncreasingSubsets`, `ShowSubmobjectsOneByOne`, `SpiralIn(shapes, { scaleFactor, fadeInFraction })` |
| Text | `AddTextLetterByLetter(text, { timePerChar })`, `RemoveTextLetterByLetter`, `AddTextWordByWord`, `TypeWithCursor(text, cursor, { buff, keepCursorY, leaveCursorOn })`, `UntypeWithCursor` |
| Movement | `MoveAlongPath`, `Homotopy(h, mob)`, `SmoothedVectorizedHomotopy`, `ComplexHomotopy`, `PhaseFlow(f, mob, { virtualTime })`, `Rotate(mob, angle, { aboutPoint, aboutEdge })`, `Rotating(mob, { angle })` (5 seconds, `linear`) |
| Numbers | `ChangingDecimal(number, f)`, `ChangeDecimalToValue(number, value)` |
| Groups and time | `AnimationGroup(...anims, { group })`, `LaggedStart`, `LaggedStartMap(m.FadeIn, group)`, `Succession`, `Wait(runTime)`, `Add(...mobs)` (0 seconds), `ChangeSpeed(anim, { 0: 1, 0.5: 3 })`, `Broadcast(mob, { focalPoint, nMobs })` |
| Updaters | `UpdateFromFunc`, `UpdateFromAlphaFunc`, `MaintainPositionRelativeTo(mob, tracked)`, `always(label.nextTo, dot, m.UP)`, `fAlways(n.setValue, () => t.getValue())`, `alwaysShift`, `alwaysRotate`, `alwaysRedraw`, `turnAnimationIntoUpdater(anim, { cycle, delay })`, `cycleAnimation`, `assertIsMobjectMethod` |
| Mobjects that change | `TracedPath(() => dot.getCenter(), { dissipatingTime })`, `AnimatedBoundary(mob, { colors, cycleRate })` |

`mob.shift` and every other method of a Mobject knows its Mobject, as a Python bound method does, so `ApplyMethod`, `always` and `fAlways` take it as in Manim.

An animation has Manim's members: `begin()`, `interpolate(alpha)`, `finish()`, `getRunTime()`, `setRunTime()`, `getRateFunc()`, `setRateFunc()`, `getSubAlpha()`, `getAllMobjects()`, `isRemover()`, `isIntroducer()` and the others. Call `begin`, `interpolate` and `finish` yourself only to drive an animation outside a play, as `turnAnimationIntoUpdater` does.

Write your own animation as in Manim: extend `m.Animation` and override `interpolateMobject(alpha)` or `interpolateSubmobject(submobject, startingSubmobject, alpha)`, or extend `m.TransformAnimation` and override `createTarget()`. Make it with `new`. It runs in JavaScript on the narration clock.

```ts
class Spin extends m.Animation {
  override interpolateMobject(alpha: number) {
    this.mobject?.becomePointsOf(this.startingMobject!).rotate(this.rateFunc(alpha) * m.PI);
  }
}
const spin = new Spin(square, { runTime: 2 });
const nudge = m.ApplyMethod(square.shift, m.RIGHT);
const counting = m.ChangeDecimalToValue(m.DecimalNumber(0), 100);
const typing = m.TypeWithCursor(m.Text("hello"), m.Rectangle({ width: 0.05, height: 0.5 }));
```

## Run times

Run times are in seconds, as in Manim CE:

- `runTime` is an option of each animation. An animation with no `runTime` has Manim's default: 1 second, except `Write` (1 second, or 2 seconds when the mobject has 15 or more parts with points), `DrawBorderThenFill` (2 seconds) and `Wiggle` (2 seconds).
- `s.play(...animations, { runTime })` sets the run time of every animation of the play, also of the animations that have their own. Without it, the play ends when its longest animation ends.
- `s.play(...animations, { rateFunc, lagRatio })` sets the rate function and the lag ratio of every animation of the play, as in Manim.
- `AnimationGroup` plays each animation for its own run time. The group is as long as its longest animation.
- `LaggedStart(...animations, { lagRatio })` starts each animation when the one before it is `lagRatio` done (default 0.05). The group ends when its last animation ends.
- `Succession` plays the animations one after another, each for its own run time. `m.Wait(runTime)` (default 1) is an animation that changes nothing: a pause in a `Succession`.
- A `runTime` on a group (also from `s.play`) stretches the whole group to that time. The parts keep their proportions.

```ts
const bars = [m.GrowFromEdge(a, m.DOWN, { runTime: 2 }), m.GrowFromEdge(b, m.DOWN, { runTime: 0.5 })];
s.play(m.AnimationGroup(...bars), m.FadeIn(label)); // 2 seconds: the label fades in 1 second
s.play(m.Succession(m.FadeIn(c, { runTime: 0.5 }), m.Wait(1), m.Indicate(c, { runTime: 0.5 }))); // 2 seconds
```

## Formulas

`m.MathTex` (math mode) and `m.Tex` (text mode, math between `$` signs) take Manim's arguments and options: the LaTeX strings, `fontSize`, `color`, `argSeparator`, `substringsToIsolate` and `texToColorMap`. Each argument, each `{{ … }}` group and each isolated substring is a part: `formula.submobjects` are the parts, and the submobjects of a part are its glyphs. `texStrings` has the LaTeX of each part.

- `getPartByTex`, `getPartsByTex`, `indexOfPart`, `indexOfPartByTex`, `setColorByTex` and `setColorByTexToColorMap` work as in Manim. A part matches when its LaTeX contains the text. Give `{ substring: false }` or `{ caseSensitive: false }` to change this.
- `m.TransformMatchingTex(a, b)` morphs each part of `a` into the part of `b` that has the same LaTeX. The other parts fade out or fade in. At the end, `b` takes the place of `a`.
- `m.TransformMatchingShapes(a, b)` does the same for any two mobjects, with the shape as the key: two members with points match when their points are the same after each is centred, scaled to height 1 and rounded to 3 decimals. The glyphs of `Text` are such members, so `TransformMatchingShapes(m.Text("listen"), m.Text("silent"))` moves the letters.

```ts
const pythagoras = m.MathTex("a^2", "+", "b^2", "=", "c^2", { fontSize: 60 });
pythagoras.setColorByTex("c", m.YELLOW);
const solved = m.MathTex("c^2", "=", "a^2", "+", "b^2", { fontSize: 60 });
const swap = m.TransformMatchingTex(pythagoras, solved, { pathArc: m.PI / 2 });
const words = m.Tex("the area is $\\pi r^2$");
const named = m.MathTex("{{E}} = {{m}}{{c^2}}").getPartByTex("c^2");
```

You do not install TeX. The glyphs are ordinary shapes, so every animation works on them. aula knows the TeX packages `base`, `ams`, `boldsymbol`, `braket`, `cancel`, `cases`, `centernot`, `extpfeil`, `gensymb`, `html`, `mathtools`, `mhchem`, `newcommand`, `physics`, `textmacros` and `upgreek`. Each part must be LaTeX that parses alone. LaTeX that does not parse, or a character that the TeX font does not have, is an error at the chapter line.

## Code

`m.Code` shows source code with syntax highlighting. It takes Manim's options in camelCase: `codeString`, `language`, `formatterStyle`, `tabWidth`, `addLineNumbers`, `lineNumbersFrom`, `background` (`"rectangle"` or `"window"`), `backgroundConfig` (`buff`, `fillColor`, `fillOpacity`, `strokeColor`, `strokeWidth`, `cornerRadius`) and `paragraphConfig` (`fontSize`, `lineSpacing`).

- `code.codeLines.submobjects[i]` is line `i` (from 0). The submobjects of a line are its characters, without the whitespace. Use a line or a character as a part: highlight it, fade it or transform it.
- `code.lineNumbers` has one submobject for each line, or is undefined without line numbers. `code.background` is the panel.
- `language` is a language name or a file extension that [bat](https://github.com/sharkdp/bat) knows, for example `typescript` (`ts`), `rust` (`rs`), `python` (`py`), `json` or `bash` (`sh`, `shell`). With no `language`, the code is plain text.
- `formatterStyle` is `"dark"` (the default: bat's One Half Dark) or `"light"` (One Half Light). The panel colours come from the style.
- Code that does not parse is not an error: aula colours what it parses. For a language with no grammar, the code is plain text, and `aula check` gives a warning at the line of the `Code` call.

```ts
const listing = m.Code({
  codeString: "function area(r: number) {\n  return Math.PI * r ** 2;\n}",
  language: "typescript",
  background: "window",
});
const body = listing.codeLines.submobjects[1];
const focus = m.SurroundingRectangle(body ?? listing);
const dim = listing.codeLines.submobjects.filter((line) => line !== body).map((line) => line.animate.setOpacity(0.3));
```

## What `m` has

| Kind | Names |
| --- | --- |
| Shapes | `AnnularSector`, `Arc`, `Arrow`, `Axes`, `BackgroundRectangle`, `Brace`, `Circle`, `CubicBezier`, `DashedLine`, `DashedVMobject`, `Dot`, `DoubleArrow`, `Ellipse`, `Line`, `NumberLine`, `Polygon`, `Rectangle`, `RegularPolygon`, `RoundedRectangle`, `Square`, `Star`, `SurroundingRectangle`, `Triangle`, `Vector` |
| Text and groups | `Code`, `DecimalNumber`, `Integer`, `MathTex`, `Tex`, `Text`, `VGroup`, `alwaysRedraw` |
| Animations | `Add`, `AddTextLetterByLetter`, `AddTextWordByWord`, `AnimationGroup`, `ApplyComplexFunction`, `ApplyFunction`, `ApplyMatrix`, `ApplyMethod`, `ApplyPointwiseFunction`, `ApplyPointwiseFunctionToCenter`, `ApplyWave`, `Blink`, `Broadcast`, `ChangeDecimalToValue`, `ChangeSpeed`, `ChangingDecimal`, `Circumscribe`, `ClockwiseTransform`, `ComplexHomotopy`, `CounterclockwiseTransform`, `Create`, `CyclicReplace`, `DrawBorderThenFill`, `FadeIn`, `FadeOut`, `FadeToColor`, `FadeTransform`, `FadeTransformPieces`, `Flash`, `FocusOn`, `GrowArrow`, `GrowFromCenter`, `GrowFromEdge`, `GrowFromPoint`, `Homotopy`, `Indicate`, `LaggedStart`, `LaggedStartMap`, `MaintainPositionRelativeTo`, `MoveAlongPath`, `MoveToTarget`, `PhaseFlow`, `RemoveTextLetterByLetter`, `ReplacementTransform`, `Restore`, `Rotate`, `Rotating`, `ScaleInPlace`, `ShowIncreasingSubsets`, `ShowPartial`, `ShowPassingFlash`, `ShowPassingFlashWithThinningStrokeWidth`, `ShowSubmobjectsOneByOne`, `ShrinkToCenter`, `SmoothedVectorizedHomotopy`, `SpinInFromNothing`, `SpiralIn`, `Succession`, `Swap`, `Transform`, `TransformAnimations`, `TransformFromCopy`, `TransformMatchingShapes`, `TransformMatchingTex`, `TypeWithCursor`, `Uncreate`, `UntypeWithCursor`, `Unwrite`, `UpdateFromAlphaFunc`, `UpdateFromFunc`, `Wait`, `Wiggle`, `Write` |
| Updaters | `always`, `fAlways`, `alwaysRedraw`, `alwaysShift`, `alwaysRotate`, `turnAnimationIntoUpdater`, `cycleAnimation`, `assertIsMobjectMethod`, `AnimatedBoundary`, `TracedPath` |
| Classes | `Mobject`, `Animation`, `TransformAnimation` (extend them for your own animation), `ValueTracker` |
| Directions | `ORIGIN`, `UP`, `DOWN`, `LEFT`, `RIGHT`, `UL`, `UR`, `DL`, `DR` |
| Constants | `FRAME_WIDTH`, `FRAME_HEIGHT`, `PI`, `TAU`, `DEGREES`, `SMALL_BUFF`, `MED_SMALL_BUFF`, `MED_LARGE_BUFF`, `LARGE_BUFF`, `BOLD`, `NORMAL` |
| Colours | `WHITE`, `BLACK`, `YELLOW` |
| Rate functions | `linear`, `smooth`, `rushInto`, `rushFrom`, `slowInto`, `doubleSmooth`, `thereAndBack`, `thereAndBackWithPause`, and `easeInSine` … `easeInOutBounce` (30 functions). Any `(t: number) => number` is a rate function too. |
| Vector helpers | `add`, `sub`, `mul`, `norm`, `lerp` |
| Not in Manim | `Polyline`, `settle` |

Each name has a doc comment, which your editor shows. A name that `m` does not have is an error: `tsc` and `oxlint` find it.

## Differences from Manim CE

- **Narration:** `defineChapter`, `paragraph`, `say` and `show` are new. `say` and `show` are tagged templates: ``say`text` ``, ``show`note`((s) => { … })``. There is no `construct` method: each move is a function of `s`, the scene (`m.Scene`), as `self` in Manim. The narration clock sets the time of each `s.play`. Refer to [Chapters](./chapters.md).
- **`s.fadeAll({ keep })`** fades out everything except the docked heading and `keep`, in 0.5 seconds. It has no other option. Manim's `clear` removes it with no animation.
- **Points** have two dimensions.
- **Colours** are `"#RRGGBB"` strings. The engine has only `m.WHITE`, `m.BLACK` and `m.YELLOW`. `m.YELLOW` is Manim's `PURE_YELLOW` (`#FFFF00`), not Manim's `YELLOW`. The palette of your kit gives the other colours.
- **Numbers:** `DecimalNumber`, `Integer` and the numbers of `NumberLine` use the house font, not `MathTex`. The `unit` is plain text right after the number (`" kg"`, `"%"`), not LaTeX. There is no `mob_class`, `show_ellipsis`, `digit_buff_per_font_unit`, `unit_buff_per_font_unit` or `include_background_rectangle`.
- **Graphs:** `NumberLine` and `Axes` have only linear scales. `plot` has no `discontinuities`, `use_vectorized` or `colorscale`. `NumberLine` has no `label_constructor` and no `add_numbers` or `add_labels` after it is made. `Axes` has no `NumberPlane` grid.
- **The default shape style** is a white stroke of width 4 and no fill, for every shape. In Manim, `Circle` is red. Give `color` for another colour.
- **`Rectangle`'s colour** is the `color` option. In Manim, `color` is also its first positional argument.
- **Text** uses the house font, Nunito Sans. `Code` uses JetBrains Mono. It has no `code_file` (read the file in the chapter), and `formatterStyle` has two of bat's themes, not the Pygments styles. `MathTex` and `Tex` use MathJax and its TeX font. They have no `tex_template` and no `tex_environment`, and `\color` is not available: colour the parts with `setColorByTex`. For lines, put `\begin{aligned} … \end{aligned}` in one part.
- **The chrome** (the title card, the chapter cards and the docked heading) is drawn by the engine with the `theme` of the workspace. Refer to [Kits](./kits.md#themes).
- **Names with no Manim equivalent:** `left()`, `right()`, `top()` and `bottom()` (numbers), `bounds()`, `fitWidth`, `becomePointsOf`, the `numDashes` option of `DashedLine` (the number of dashes, in place of `dashLength`), and the names in the "Not in Manim" row.
- **Indexing:** `group[i]`, `group.length` and iteration use the submobjects only. In Manim CE, a mobject that has points of its own (an arrow, for example) is also item 0 of itself. Here `arrow[0]` is its tip.
- **An animation plays one time.** Make a new animation for each `s.play`.
- **Rate functions** take only `t`. Manim's extra arguments have their default values: `inflection` 10 for `smooth`, `rushInto`, `rushFrom` and `thereAndBack`, and `pause_ratio` 1/3 for `thereAndBackWithPause`. For another value, write your own function. The other Manim rate functions (`smoothstep`, `running_start`, `not_quite_there`, `wiggle`, `lingering`, `exponential_decay`, `squish_rate_func`) are not in `m`.
- **`TransformMatchingShapes` and `TransformMatchingTex`** match parts one to one, in order. In Manim, all the parts with one key make one group that morphs into the group with that key in the target. The other parts fade in place. In Manim, they also move toward the parts that have no match. `transformMismatches`, `fadeTransformMismatches` and `keyMap` work as in Manim.
- **Complex numbers** are `[re, im]`, as points are: `ApplyComplexFunction((z) => …, mob)` and `ComplexHomotopy((z, t) => …, mob)` take and give `[re, im]`.
- **`Homotopy`** takes `(x, y, z, t) => [x, y]`, and `z` is 0. `applyFunctionKwargs` has `aboutPoint` and `aboutEdge`.
- **`ApplyMethod(mob.method, ...args)`** gives all the arguments to the method. Give the animation options with `setRunTime` and `setRateFunc`, or with `s.play`.
- **The engine runs most animations.** Their `createTarget`, `createStartingMobject`, `getOutline` and the other members give what Manim's give, but the engine does not call them. A subclass of `m.Animation` or `m.TransformAnimation` runs in JavaScript, and its members do the work, as in Manim.
- **`DrawBorderThenFill`** without `strokeWidth` draws each outline in the stroke width of its part. In Manim, the outline is 2 wide.
- **`Add(a, b)`** adds the mobjects as one group. `AddTextWordByWord` shows the parts of the text (the submobjects) one after another.
- **The parameter `function`** of `ApplyFunction`, `ApplyPointwiseFunction`, `ApplyPointwiseFunctionToCenter`, `ApplyComplexFunction` and `PhaseFlow` is `func`: JavaScript reserves the word. It is the same positional argument.
- **`Unwrite(mob, { reverse: false })`** removes the mobject at the end, as with `reverse: true`. In Manim, it stays on the scene with no points.

## Out of scope

[`packages/aula/manim-ce.json`](../../packages/aula/manim-ce.json) lists every public class, function, constant and option of Manim CE, with its CE signature. `packages/aula/scripts/manim-ce.py` makes it from the CE source. A test (`packages/aula/src/manim-ce.test.ts`) fails when a CE name is not in `m` and not in this table. A key is a CE name in camelCase (`Arc`), a member (`Mobject.getImage`), an option (`Rotate(axis)`, `Mobject.rotate(axis)`) or a whole module (`manim.utils.file_ops`).

| CE names | Reason |
| --- | --- |
| `manim.mobject.three_d.three_dimensions`, `manim.mobject.three_d.polyhedra`, `manim.mobject.three_d.three_d_utils`, `ThreeDAxes`, `manim.scene.three_d_scene` | 3D. aula draws in 2D. |
| `IN`, `OUT`, `Z_AXIS`, `Mobject(dim)`, `Mobject.depth`, `Mobject.getZ`, `Mobject.setZ`, `Mobject.matchZ`, `Mobject.matchDepth`, `Mobject.scaleToFitDepth`, `Mobject.stretchToFitDepth`, `Mobject.getZenith`, `Mobject.getNadir`, `Mobject.become(matchDepth)`, `Mobject.rotate(axis)`, `Mobject.setZIndexByZPoint3D`, `Rotate(axis)`, `VMobject.setShadeIn3d` | 3D: a point has two numbers. |
| `manim.renderer.cairo`, `manim.scene.moving_camera_scene`, `manim.scene.zoomed_scene`, `Scene(cameraClass)`, `Scene.camera` | Cameras. The frame of a video does not move. |
| `manim.mobject.types.image_mobject`, `RESAMPLING_ALGORITHMS`, `manim.utils.images`, `Mobject.getImage`, `Mobject.show`, `Mobject.saveImage`, `Scene.getImage`, `Scene.show`, `VMobject.colorUsingBackgroundImage`, `VMobject.getBackgroundImage`, `VMobject.matchBackgroundImage`, `VMobject(backgroundImage)` | Images. aula has no picture object yet. |
| `manim.mobject.svg.svg_mobject` | SVG files. aula has no picture object yet. |
| `manim.mobject.opengl.dot_cloud`, `manim.mobject.opengl.opengl_point_cloud_mobject`, `manim.manager`, `RendererType` | The OpenGL renderer. aula records Lottie. |
| `manim.scene.vector_space_scene` | Scene classes. Each move gets the scene `s` of its row. Use `m.NumberPlane` and the animations in a move. |
| `Scene(renderer)`, `Scene(alwaysUpdateMobjects)`, `Scene(randomSeed)`, `Scene(skipAnimations)`, `Scene.renderer`, `Scene.render`, `Scene.setup`, `Scene.tearDown`, `Scene.construct`, `Scene.nextSection`, `manim.scene.section`, `manim.scene.scene_file_writer`, `manim.timeline` | The rows and the narration clock. A chapter is a list of rows, and the narration sets the time of each move. Refer to [Chapters](./chapters.md). |
| `Scene.addSubcaption`, `Scene.play(subcaption)`, `Scene.play(subcaptionDuration)`, `Scene.play(subcaptionOffset)`, `Scene.addSound`, `manim.utils.sounds` | The narration gives the sound and the subtitles. |
| `Scene.wait(stopCondition)`, `Scene.waitUntil` | The narration clock sets the end of a wait, not a condition. |
| `Scene.interactiveEmbed`, `Scene.interact`, `Scene.embed`, `Scene.checkInteractiveEmbedIsValid`, `Scene.onMouseMotion`, `Scene.onMouseScroll`, `Scene.onMouseDrag`, `Scene.onMousePress`, `Scene.onKeyPress`, `Scene.onKeyRelease`, `Scene.mouseScrollOrbitControls`, `Scene.mouseDragOrbitControls`, `Scene.setKeyFunction` | Interactive windows. aula records a video. |
| `manim._config`, `manim.utils.commands`, `manim.plugins`, `SCENE_NOT_FOUND_MESSAGE`, `CHOOSE_NUMBER_MESSAGE`, `INVALID_NUMBER_MESSAGE`, `NO_SCENE_MESSAGE`, `QUALITIES`, `DEFAULT_QUALITY`, `EPILOG`, `CONTEXT_SETTINGS`, `SHIFT_VALUE`, `CTRL_VALUE` | The Manim command, its settings and its plugins. aula has its own command, and one frame size and frame rate: use `m.FRAME_WIDTH` and `m.FRAME_HEIGHT`. |
| `manim.utils.file_ops`, `manim.utils.config_ops`, `manim.utils.iterables` | Python helpers for files, dictionaries and lists. Use the JavaScript ones. |
| `manim.utils.tex`, `manim.utils.tex_templates`, `manim.mobject.text.typst_mobject` | TeX templates and Typst. MathJax draws `MathTex` and `Tex`, with the packages that [Formulas](#formulas) lists. |
| `Rotating(axis)`, `Transform(pathArcAxis)` | 3D: a rotation in 2D has no axis. |
| `Wait(stopCondition)` | The narration clock sets the end of a wait, not a condition. |
| `Animation.copy` | An animation plays one time: make a new one for each play. |
| `Animation.setDefault` | Global defaults. One engine runs all the chapters of a project (in the web app, all the projects), so a default that one chapter changes would change the others. Give the options in each call. |
| `overrideAnimation`, `Animation(useOverride)` | A decorator on a Mobject class. Node runs chapters with type stripping, which has no decorators. Call the animation that you want. |
| `Succession.updateActiveAnimation`, `Succession.nextAnimation` | Steps of the loop of a Succession, which the engine plays. `buildAnimationsWithTimings` gives the timings. |
| `ChangeSpeed.addUpdater(index)` | Updaters run in the order that they were added: `addUpdater` has no index. |
| `ApplyFunction(function)`, `ApplyPointwiseFunction(function)`, `ApplyPointwiseFunctionToCenter(function)`, `ApplyComplexFunction(function)`, `PhaseFlow(function)` | JavaScript reserves `function`: the parameter is `func`, in the same place. |
