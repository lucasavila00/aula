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

A point has two numbers: `[x, y]`. JavaScript has no operators for arrays, so `m.add`, `m.sub`, `m.mul` and `m.norm` are functions. `m.interpolate(a, b, t)` gives the point between two points.

```ts
const a: m.Point = [1, 2];
const b = m.add(a, m.mul(m.RIGHT, 3)); // [4, 2]
const middle = m.interpolate(a, b, 0.5); // [2.5, 2]
const length = m.norm(m.sub(b, a)); // 3
```

## `animate`, updaters and trackers

`mob.animate`, `mob.width`, `mob.height` and `mob.submobjects` work as in Manim. `addUpdater`, `removeUpdater`, `ValueTracker` and `alwaysRedraw` work as in Manim. The objects that the function of `alwaysRedraw` makes are for one frame: the engine frees them after it takes the result, and a later use of one of them is an error. `become` with an object of the same shape keeps the members of the object and takes their points and styles, as in Manim. `removeUpdater(f)` removes the updater `f` from this node only. In a move, an updater with `dt` runs on the real clock, unless `addUpdater(f, { clock: "move" })` puts it on the clock of the move: refer to [Updaters in a move](./chapters.md#updaters-in-a-move).

Each node of the picture has one `m.Mobject`, so `===` compares nodes: `group.submobjects[0] === circle` is true when `circle` is the first submobject of `group`. A copy is a new node. As in Manim, `mob[i]`, `mob.length` and `for (const x of mob)` use `mob.split()`: the mobject itself when it has points of its own, then its submobjects. So `group[i]` is submobject `i` of a group, and `arrow[0]` is the arrow and `arrow[1]` its tip. A negative `i` counts from the end; out of range, it is undefined.

`mob.animate` chains the methods of a mobject that return the mobject. They change a copy, and the animation morphs `mob` into the copy:

- Position: `shift`, `moveTo`, `nextTo`, `toEdge`, `toCorner`, `alignTo`, `alignOnBorder`, `shiftOntoScreen`, `center`, `setX`, `setY`, `setCoord`, `matchX`, `matchY`, `matchCoord`, `rotate`, `rotateAboutOrigin`, `flip`, `putStartAndEndOn`, `arrange`, `arrangeInGrid`, `spaceOutSubmobjects`, `applyFunctionToPosition`, `applyFunctionToSubmobjectPositions`.
- Size: `scale`, `stretch`, `stretchAboutPoint`, `rescaleToFit`, `scaleToFitWidth`, `scaleToFitHeight`, `stretchToFitWidth`, `stretchToFitHeight`, `matchWidth`, `matchHeight`, `matchDimSize`, `replace`, `surround`.
- Style: `setColor`, `setFill`, `setStroke`, `setOpacity`, `fade`, `fadeTo`, `matchColor`, `toOriginalColor`, `setColorByGradient`, `setSubmobjectColorsByGradient`, `setColorsByRadialGradient`, `setSubmobjectColorsByRadialGradient`, `interpolateColor`, `setZIndex`.
- Shape: `become`, `matchPoints`, `applyFunction`, `applyMatrix`, `applyComplexFunction`, `applyPointsFunctionAboutPoint`, `reversePoints`, `repeat`, `pointwiseBecomePartial`, `interpolate`.
- Children: `insert`, `addToBack`, `sort`, `shuffle`, `invert`, `addBackgroundRectangle`.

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

As in Manim, the animations of one `s.play` change their objects in order on each frame. When two of them change the same object, such as `group.animate` and `label.animate` of a member of `group`, the later one wins for it, and `aula check` gives a warning at the line of the play. Chain the methods on one `.animate`, play the animations in two plays, or animate the parts separately.

To set up a state with the same code as a move, call `begin()` and `finish()` of the animation, as in Manim: it goes to its end at once, off stage.

```ts
const box = m.Square({ sideLength: 1 });
const move = box.animate.moveTo([2, 0]);
move.begin();
move.finish();
```

## Mobject methods

The other methods of Manim's `Mobject` work as in Manim, with the options in one last object:

- `m.Mobject({ color, name, zIndex, target })` is an empty Mobject. `instanceof m.Mobject` is true for every Mobject.
- Children: `insert(index, mob)`, `addToBack(...mobs)`, `sort(pointToNumFunc, { submobFunc })`, `shuffle({ recursive })`, `invert({ recursive })`, `split()`, `nonemptySubmobjects()`, `familyMembersWithPoints()`, `getFamily()`. `set({ width, height, zIndex, name, target })` sets attributes.
- Points: `getAllPoints()`, `getNumPoints()`, `getPointsDefiningBoundary()`, `getBoundaryPoint(direction)`, `getCenterOfMass()`, `getMidpoint()`, `getStartAndEnd()`, `proportionFromPoint(point)` (an error when the point is not on the path), `getPieces(n)`, `getExtremumAlongDim({ points, dim, key })`, `getCoord(dim, direction)`, `getX(direction)`, `getY(direction)`, `lengthOverDim(dim)`, `reduceAcrossDimension(f, dim)`, `isOffScreen()`, `hasNoPoints()`.
- Placing: `nextTo(mob, direction, { buff, alignedEdge, submobjectToAlign, indexOfSubmobjectToAlign, coorMask })`, `moveTo(target, { alignedEdge, coorMask })` (`coorMask: [1, 0]` moves along x only), `rotate(angle, { aboutPoint, aboutEdge })`, `flip(axis, { aboutPoint, aboutEdge })` (a mirror image across the line in direction `axis`), `stretch(factor, dim, { aboutPoint, aboutEdge })`, `alignOnBorder(direction, buff)`, `shiftOntoScreen({ buff })`.
- `arrangeInGrid({ rows, cols, buff, cellAlignment, rowAlignments, colAlignments, rowHeights, colWidths, flowOrder })`: `buff` can be `[horizontal, vertical]`. `rowAlignments` has one character for each row (`u`, `c`, `d`), `colAlignments` one for each column (`l`, `c`, `r`). A size that is `undefined` fits its row or column. `flowOrder` is `"rd"` (right, then down) by default.
- Style: `setColor(color, { family })`, `fade(darkness, { family })` and `fadeTo(color, alpha, { family })` change only this node with `family: false`. `getColor()` is the stroke colour, or the fill colour when there is no stroke. `setZIndex(z, { family })` and the `zIndex` property: the frame draws the members on the stage sorted by `zIndex`, so a higher value is on top; equal values keep the order of the stage.
- `become(mob, { matchHeight, matchWidth, matchCenter, stretch })`.
- `alignData(mob)`, `interpolate(a, b, alpha, pathFunc)` and `interpolateColor(a, b, alpha)` morph by hand, for example in `UpdateFromAlphaFunc`. `interpolate` needs the same number of points: call `a.alignData(b)` first. `alignPoints`, `alignSubmobjects`, `nullPointAlign`, `addNMoreSubmobjects` and `pushSelfIntoSubmobjects` are the steps of `alignData`.
- Updaters: `addUpdater(f, { index, callUpdater, clock })`, `getUpdaters()`, `getFamilyUpdaters()`, `getTimeBasedUpdaters()` and `hasTimeBasedUpdater()` (an updater with two parameters takes `dt`), `matchUpdaters(mob)`, and `{ recursive }` on `update`, `clearUpdaters`, `suspendUpdating` and `resumeUpdating`. `mob.always.nextTo(label, m.UP)` adds an updater that calls the method on every frame, and calls it now.

```ts
const row = m.VGroup(m.Square(), m.Circle(), m.Triangle()).arrangeInGrid({ cols: 3, colAlignments: "lcr" });
row.setColorByGradient(m.YELLOW, m.WHITE);
const badge = m.Dot().setZIndex(1);
badge.always.nextTo(row, m.UP);
const mirrored = m.Polygon([0, 0], [2, 0], [0, 1]).flip(m.UP);
```

## Paths: `m.VMobject`

`m.VMobject(opts)` is a Mobject with no points. It takes the style options of a shape, and `jointType`, `capStyle`, `preFunctionHandleToAnchorScaleFactor` (0.01), `makeSmoothAfterApplyingFunctions` (false), `toleranceForPointEquality` (1e-6) and `closeNewPoints`. Every Mobject has the methods of Manim's `VMobject`:

- Build a path: `startNewPath(point)`, `addLineTo(point)`, `addCubicBezierCurveTo(handle1, handle2, anchor)`, `addQuadraticBezierCurveTo(handle, anchor)`, `addSmoothCurveTo(anchor)` or `addSmoothCurveTo(handle2, anchor)`, `addPointsAsCorners(points)`, `closePath()`, `addCubicBezierCurve(a1, h1, h2, a2)`, `addCubicBezierCurves(curves)`, `addSubpath(points)`, `appendPoints(points)`, `appendVectorizedMobject(mob)`. A call that needs a last point on a path with no points is an error: call `startNewPath` first.
- Set a path: `setPointsAsCorners(points)` (straight lines), `setPointsSmoothly(points)`, `setAnchorsAndHandles(a1, h1, h2, a2)`, `clearPoints()`, `resizePoints(n)`, `insertNCurves(n)`, `makeSmooth()`, `makeJagged()`, `changeAnchorMode(mode)`, `scaleHandleToAnchorDistances(k)`, `reverseDirection()`, `forceDirection("CW" | "CCW")`.
- Read a path: `getAnchors()`, `getStartAnchors()`, `getEndAnchors()`, `getAnchorsAndHandles()`, `getSubpaths()`, `getNumCurves()`, `getNthCurvePoints(n)`, `getNthCurveFunction(n)`, `getNthCurveLength(n)`, `getCurveFunctions()`, `getArcLength()`, `getLastPoint()`, `hasNewPathStarted()`, `getSubcurve(a, b)`, `getDirection()`.
- Style: `setStyle({ fillColor, fillOpacity, strokeColor, strokeWidth, strokeOpacity, family })`, `getStyle()`, `matchStyle(mob)`, `setFill(color, { opacity, family })`, `setStroke(color, { width, opacity, family })`, `setOpacity(opacity, { family })`, `scale(k, { scaleStroke })`, `setCapStyle(m.CapStyleType.ROUND)`, the `capStyle` and `jointType` properties (`m.LineJointType`), `getFillRgbas()` and `getStrokeRgbas()`.
- `applyFunction(f)` first moves each handle close to its anchor, maps the points, then moves the handles back, as Manim does: a curve stays near the mapped path. With `makeSmoothAfterApplyingFunctions`, the path is then smooth.

```ts
const tick = m.VMobject({ strokeWidth: 6, capStyle: m.CapStyleType.ROUND });
tick.startNewPath([-1, 0]).addLineTo([-0.3, -0.7]).addLineTo([1, 0.8]);
const wave = m.VMobject().setPointsSmoothly([[-3, 0], [-1, 1], [1, -1], [3, 0]]);
const length = wave.getArcLength();
```

## The scene

`s` is Manim's `self` in `construct`. Besides `play`, `add`, `remove`, `bringToFront`, `bringToBack` and `wait`:

- `s.addForegroundMobjects(...mobs)` adds the mobjects and keeps them in front: each later `add` moves them back to the front. `s.removeForegroundMobjects(...mobs)` stops this; they stay on the stage. `addForegroundMobject` and `removeForegroundMobject` take one.
- `s.replace(old, new)`: `new` takes the place of `old` on the stage, or inside the object that holds it. An `old` that is not on the stage is an error.
- `s.clear()` removes every object now, with no animation. The docked heading stays.
- `s.getTopLevelMobjects()` and `s.getMobjectFamilyMembers()`: the objects on the stage, without the docked heading.
- `s.addUpdater(f)` runs `f(dt)` on every frame, after the updaters of the objects. `s.removeUpdater(f)` removes it. `s.updateMobjects(dt)` and `s.updateSelf(dt)` run the updaters now.
- `s.pause(duration)` is `s.wait(duration)`: in a move, `s.pause()` is one part. `s.time` is the seconds since the chapter start; in a move, it is the clock of the move (refer to [the scene calls](./chapters.md#the-calls)).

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

- `m.Brace(mob, direction, { buff, sharpness, ...style })` (`buff` 0.2, `sharpness` 2) has Manim's outline, in any direction. It has `getTip()`, `getDirection()`, `putAtTip(mob, { useNextTo, buff, alignedEdge })`, `getText(...strings)` (a `Tex`) and `getTex(...strings)` (a `MathTex`), as in Manim.
- `m.BraceBetweenPoints(point1, point2, direction)`, `m.ArcBrace(arc, direction)` (`m.RIGHT` outside, `m.LEFT` inside), `m.BraceLabel(obj, text, { braceDirection, labelConstructor, fontSize, buff, braceConfig })` and `m.BraceText(obj, text, opts)` work as in Manim. A BraceLabel has `brace`, `label`, `creationAnim(labelAnim, braceAnim)`, `shiftBrace(obj)`, `changeLabel(...text)` and `changeBraceLabel(obj, ...text)`.
- `m.DecimalNumber(number, opts)` and `m.Integer(number, opts)` take `numDecimalPlaces`, `includeSign`, `groupWithCommas`, `unit`, `edgeToFix`, `fontSize` and `color`. `setValue`, `getValue` and `incrementValue` work as in Manim, also in an updater and in `.animate`. The submobjects are the glyphs.
- `m.NumberLine(opts)` takes Manim's options, also `scaling` (`m.LinearBase(scaleFactor)` or `m.LogBase(base, customLabels)`), `labelConstructor` and `tipShape` (a tip of [Arrows, arcs and curves](#arrows-arcs-and-curves)). It has `n2p`, `p2n`, `numberToPoint`, `pointToNumber`, `getUnitSize`, `getTickRange`, `getTick`, `addTicks`, `getTickMarks`, `getNumberMobject`, `getNumberMobjects`, `getLabels`, `addNumbers`, `addLabels`, `rotateAboutZero`, `rotateAboutNumber`, `ticks`, `numbers`, `labels` and `tip`. As in Manim, it is a `Line`: it has the line and tip methods. `m.UnitInterval(opts)` is the line from 0 to 1.
- `m.Axes(opts)` takes `xRange`, `yRange`, `xLength`, `yLength`, `axisConfig`, `xAxisConfig`, `yAxisConfig` and `tips`. It has the methods of Manim's `CoordinateSystem`: `c2p`, `p2c`, `pr2pt`, `pt2pr`, `getAxes`, `getAxis`, `getOrigin`, `plot(f, { xRange, colorscale, colorscaleAxis, ...style })`, `plotImplicitCurve`, `plotParametricCurve`, `plotPolarGraph`, `plotDerivativeGraph`, `plotAntiderivativeGraph`, `plotLineGraph`, `inputToGraphPoint` (`i2gp`), `getGraphLabel`, `getArea`, `getRiemannRectangles`, `getSecantSlopeGroup`, `getVerticalLine`, `getHorizontalLine`, `getLinesToPoint`, `getVerticalLinesToGraph`, `getTLabel`, `slopeOfTangent`, `angleOfTangent`, `addCoordinates`, the axis labels, `xAxis` and `yAxis`.
- `m.NumberPlane(opts)`, `m.ComplexPlane(opts)` and `m.PolarPlane(opts)` are axes with a grid. They take `backgroundLineStyle`, `fadedLineStyle`, `fadedLineRatio` and `makeSmoothAfterApplyingFunctions` (true: after `applyFunction`, the lines are smooth curves). They have `getVector(coords)`, `prepareForNonlinearTransform`, `backgroundLines` and `fadedLines`. A complex number is `[re, im]`. `PolarPlane` takes `radiusMax`, `size`, `radiusStep`, `azimuthStep`, `azimuthUnits`, `azimuthCompactFraction`, `azimuthOffset`, `azimuthDirection`, `azimuthLabelBuff`, `azimuthLabelFontSize` and `radiusConfig`.
- `m.BarChart(values, opts)` (`barNames`, `barColors`, `barWidth`, `barFillOpacity`, `barStrokeWidth`, and the options of Axes) has `bars`, `getBarLabels` and `changeBarValues`. `m.SampleSpace(opts)` has `divideHorizontally`, `divideVertically`, the brace labels and `addTitle`.
- `m.Graph(vertices, edges, opts)` and `m.DiGraph(vertices, edges, opts)` take `layout` (`"spring"`, `"circular"`, `"kamada_kawai"`, `"partite"`, `"random"`, `"shell"`, `"spectral"`, `"spiral"`, `"tree"`, positions or a function), `layoutScale`, `layoutConfig`, `labels`, `vertexConfig`, `edgeConfig`, `vertexType` and `edgeType`. `graph.get(vertex)` and `graph.get([u, v])` are Manim's `graph[vertex]` and `graph[(u, v)]`. They have `addVertices`, `removeVertices`, `addEdges`, `removeEdges` and `changeLayout`.

## Vector fields, point clouds and the banner

- `m.ArrowVectorField(func, opts)` draws a `Vector` at each point of the grid of `xRange` and `yRange` (by default the frame, every 0.5). `func` takes a point and gives a vector. The colour comes from `colorScheme` (the length of the vector by default) on the gradient of `colors`, from `minColorSchemeValue` to `maxColorSchemeValue`, or is the one `color`. It takes `lengthFunc`, `opacity` and `vectorConfig`, and has `getVector(point)`.
- `m.VectorField(func, opts)` has no picture. Every field has `nudge(mob, dt, substeps, pointwise)`, `nudgeSubmobjects`, `getNudgeUpdater`, `startSubmobjectMovement`, `stopSubmobjectMovement`, `fitToCoordinateSystem`, `posToColor`, `shiftFunc` and `scaleFunc` (also `m.VectorField.shiftFunc`).
- `m.StreamLines(func, opts)` traces agents that start near the points of the grid and move with the field for `virtualTime`. It takes `noiseFactor`, `nRepeats`, `dt`, `virtualTime`, `maxAnchorsPerLine`, `padding`, `strokeWidth` and `opacity`. `create(lagRatio, runTime)` draws the lines. `startAnimation({ warmUp, flowSpeed, timeWidth, rateFunc })` makes them flow on an updater, as in Manim: give the flow time with `s.wait()`, a part of the move. `endAnimation()` is an animation that ends the flow.
- `m.PMobject(opts)`, `m.Mobject1D(opts)`, `m.Mobject2D(opts)`, `m.PGroup(...clouds)`, `m.PointCloudDot(opts)` and `m.Point(location, opts)` are Manim's point clouds. Each point is a square block of `strokeWidth` whole pixels of the 854×480 frame, as Manim's camera draws it: the point is truncated to its pixel, and the block goes from 1 pixel before it to 2 pixels after it (for a width of 4), with no antialiasing. They have Manim's methods: `addPoints(points, { rgbas, color, alpha })`, `addLine`, `setColor`, `setStrokeWidth`, `setColorByGradient`, `setColorsByRadialGradient({ center, radius, innerColor, outerColor })`, `filterOut`, `thinOut`, `sortPoints`, `fadeTo`, `getAllRgbas`, `ingestSubmobjects` and the others. `m.Point` is also the type of a point.
- `m.ManimBanner(darkTheme)` is Manim's logo. `banner.create()` and `banner.expand(runTime, direction)` are its animations.

```ts
const plane = m.NumberPlane();
const field = m.ArrowVectorField(([x, y]) => [-y, x], { xRange: [-3, 3, 1], yRange: [-2, 2, 1] });
const flow = m.StreamLines(([x, y]) => [Math.sin(y), Math.cos(x)], { strokeWidth: 2 });
const graph = m.Graph([1, 2, 3], [[1, 2], [2, 3]], { layout: "circular", labels: true });
const cloud = m.PointCloudDot({ radius: 1 });
```
```ts
const axes = m.Axes({ xRange: [0, 10, 1], yRange: [0, 100, 10], xLength: 8, yLength: 4 });
const graph = axes.plot((x) => x * x, { color: m.YELLOW });
const labels = axes.getAxisLabels("t", "d");
const value = m.DecimalNumber(0, { numDecimalPlaces: 1 }).nextTo(axes, m.UP);
value.addUpdater((d) => d.setValue(axes.p2c(graph.getEnd())[1]));
const width = m.Brace(axes.xAxis, m.DOWN).getText("time");
```

## Shapes and layout

Every shape takes Manim's style options with its geometry options: `color` (the fill and stroke colour), then `fillColor`, `fillOpacity`, `strokeColor`, `strokeWidth` and `strokeOpacity`. A shape with no style options has Manim's default style: a stroke of width 4 and no fill, in the ink of the theme (`theme.picture.ink`, white by default) for most shapes, red for `Circle` and `Ellipse`, and blue for `Polygon`, `Polygram`, `RegularPolygon`, `RegularPolygram`, `Triangle`, `Star` and `ConvexHull`. `Dot` and `AnnularSector` have a fill of the ink and no stroke. A text with no `color` is in the ink too.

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

## Files

A video and a kit use files: a picture of `m.Image`, a clip or a picture of an [`embed`](./chapters.md#clips-between-says), and a font file of `fonts`. **A file is an import**, as in Vite: the module imports the file, and gives its default export, an `Asset`, to the call.

```ts
import { m } from "@beff/aula";
import photo from "./pictures/photo.png";

const picture = m.Image(photo, { height: 3 });
```

- The path of the import starts at the folder of the module, like the import of a module. `aula check` stops at the line of the import when no file is there (`import-missing`), and when the extension is not one of a module or of a file that aula loads (`import-kind`). The error names the file that it looked for, and the fix.
- aula loads these extensions: `mp4`, `webm`, `wav`, `mp3`, `png`, `jpg`, `jpeg`, `webp`, `gif`, `svg`, `ttf` and `otf`. `@beff/aula` declares their modules for TypeScript, so `import logo from "./logo.svg"` has the type `Asset`.
- An asset is a value: a helper, a card or a kit takes it, and the file stays the file of the import. `m.Image`, `embed` and `fonts` take only an asset. A string is an error with the fix (`asset-path`).
- The file has one name: its real path from the root of the run, after the links are resolved. A kit that is a link to a folder in the root (a `file:` or workspace package: `node_modules/logo-kit` is a link to `logo-kit/`) has the path of that folder, for example `logo-kit/brand/logo.svg`. A package whose real folder is outside the root has the name `node_modules/<name>/<path>`. `aula check`, `preview`, `export` and `web` read the file from the disk. `aula site` carries each imported file, one time, at the same name, and no other file.
- A kit ships its files in its package and imports them. A video replaces a kit file with its own import: the kit takes an optional asset. Refer to [Files of a kit](./kits.md#files-of-a-kit).
- The `sources` of a [`paragraph`](./chapters.md) are not files of the video: they start at the working directory, and no command loads them.

`aula check` reports a problem of the content of a file at the line of the call that uses it (`m.Image`, `embed`, or `AulaVideo` for a font). A problem on the title card adds `title card of` with the line of `AulaVideo`. A frame in a package has the name of its file: `logo-kit/card.ts` for a kit in the root, `node_modules/<name>/<path>` for a package outside it.

| Code | When |
| --- | --- |
| `import-missing` | No file at the path of an import. |
| `import-kind` | An import of a file that is not a module and not a file that aula loads. |
| `asset-path` | A value that is not an imported file, for example a string. |
| `asset-kind` | The wrong kind for the call: a video in `m.Image`, a picture as a clip, a picture as a font. |
| `asset-missing` | The file is gone since the import. |
| `asset-file` | The file is too large, or aula refuses its content. |
| `font-file` | A font file that is not a TTF or OTF font, or that is too large. |

## Images

`m.Image(file, { height, width })` is a picture from an [imported file](#files), an object of the scene like a shape. It moves, scales, rotates and fades with the same calls (`shift`, `scale`, `rotate`, `m.FadeIn`, `setOpacity`, `animate`), and it is cropped like the other objects: the frame cuts what is outside it. It is 2 units high and as wide as the file's ratio gives; `height` or `width` fits it to that size. Its opacity is its fill opacity. It has no stroke.

```ts
import shot from "./pictures/photo.png";

const photo = m.Image(shot, { height: 3 }).shift(m.mul(m.LEFT, 3));
s.play(m.FadeIn(photo));
s.play(photo.animate.shift(m.UP).rotate(m.PI / 12));
```

| Format | What aula draws |
| --- | --- |
| PNG, JPEG, WebP | The file, as it is. |
| GIF | The first frame. The file is cut after it, so every viewer shows the same frame. |
| SVG | One picture, with the fills, strokes and gradients of the file. Its own size is its `width` and `height` (or its `viewBox`). It is drawn at the largest size it shows in the chapter, so it is sharp when a move or the camera scales it. |

Rules:

- The file is an import ([Files](#files)). Make `m.Image` in a move, in the timeline or in a card (the title card too). The import is at the top of the module.
- `aula check` stops at the line of the import when the file is missing, and at the line of `m.Image` when the file has an unknown format or is too large: a file has a maximum of 10 MB and 36 million pixels.
- An SVG file is one picture, like a PNG: it moves, scales, rotates and fades as one object. It is not a group of shapes, so `m.Create` and `m.Write` do not draw its paths one by one. Use it for a logo or a diagram that the person gave you.
- `aula check` parses an SVG file with resvg, the renderer of the export. A file that does not parse, or in which resvg finds nothing to draw, is an error at the line of the call.
- Each viewer shows one still, so aula refuses a file whose picture depends on the viewer, with the fix in the message: an animated WebP, a JPEG with an EXIF orientation (turn it upright and save it again), a CMYK or 12-bit JPEG, and an SVG with a script, an animation, a `<foreignObject>`, text, an `<image>`, or a reference to another file (turn the text into paths). An animated PNG loses its animation chunks and shows its first image.
- The picture is embedded in the scene of the chapter, so `aula web`, the Pages site, `preview` and `export` show the same file. `aula site` carries the file: refer to [Files](#files).
- Each picture is a texture (#896). Before the chapter plays, aula finds the largest size of the picture on screen in the chapter, and makes the texture at that size, with smaller copies at 1/2, 1/4 and so on (a mip chain, made in linear light). A frame draws the picture from the two copies nearest to its size and blends them, so a move, a turn, a fade, a zoom or a scale makes no new pixels, and a slow zoom does not jump. The preview, the export and the web player make the same textures with the same code; the browser and the export scale them a little differently at the edges. A raster file gives at most its own pixels, so a PNG, JPEG, WebP or GIF that shows larger than the file is softer. An SVG file is drawn at the size of its texture, with resvg.
- A texture side is at most 8192 pixels. When a picture shows larger than that in the 1280×720 export (with the most zoom of the camera mode), the rules of [`@beff/aula-method`](./kits.md#editorial-rules) warn at the move (`picture-too-large`), and aula draws the picture at 8192 pixels. Show it smaller.


## Arrows, arcs and curves

The shapes of Manim's `geometry` modules and `FunctionGraph` take Manim's arguments and defaults.

- `m.CurvedArrow(start, end, { angle, tipShape })` and `m.CurvedDoubleArrow(start, end, { angle, tipShapeStart, tipShapeEnd })` are arcs with tips. `angle` is `TAU / 4` by default: the arrow bends counter-clockwise. A negative angle bends it the other way.
- `m.ArcBetweenPoints(start, end, { angle, radius })`: give `angle`, or `radius` (the arc on a circle of that radius). A radius smaller than half the distance between the points is an error.
- `m.Arrow(start, end, { pathArc, tipShape, tipLength })` and `m.DoubleArrow`: `pathArc` bends the arrow into an arc. `start` and `end` of `Line` and `Arrow` can be mobjects: the line goes between their edges.
- Tips: `m.ArrowTriangleFilledTip` (the default), `m.ArrowTriangleTip`, `m.ArrowCircleTip`, `m.ArrowCircleFilledTip`, `m.ArrowSquareTip`, `m.ArrowSquareFilledTip` and `m.StealthTip`. Give one as `tipShape`. A tip has `base`, `tipPoint`, `vector`, `tipAngle` and `length`.
- Every line, arc and arrow has Manim's tip methods: `addTip({ tip, tipShape, tipLength, tipWidth, atStart })`, `createTip`, `getUnpositionedTip`, `positionTip`, `resetEndpointsBasedOnTip`, `assignTipAttr`, `hasTip`, `hasStartTip`, `popTips`, `getTips`, `getTip`, `getDefaultTipLength`, `getFirstHandle` and `getLastHandle`. They use `getStart`, `getEnd` and the handles, as in Manim: `m.DashedLine(a, b).addTip()` reads them from its dashes and puts the tip at the end of the line. `getStart`, `getEnd` and `pointFromProportion` on an object with no points of its own (a group) are an error, as in Manim. `arc.getAngle()` is the angle that the arc turns by (`arc.angle`), as in Manim.
- Lines: `setPointsByEnds`, `setPathArc`, `getProjection`, `getSlope`, `setAngle` and `setLength`. Arrows: `scale(factor, { scaleTips })` keeps the tip size by default. Arcs: `getArcCenter`, `moveArcCenterTo` and `stopAngle`. Circles: `surround`, `pointAtAngle` and `m.Circle.fromThreePoints(p1, p2, p3)`.
- Angles: `m.Angle(line1, line2, { radius, quadrant, otherAngle, dot, elbow })` and `m.RightAngle(line1, line2, { length })`. `getValue({ degrees })`, `getLines()` and `m.Angle.fromThreePoints(A, B, C)`.
- Polygrams: `m.Polygram(group1, group2, …)`, `m.RegularPolygram(n, { density })`, `m.Star(n, { innerRadius, density, startAngle })`, `m.ConvexHull(...points)` and `m.Cutout(shape, ...holes)`. They have `getVertices`, `getVertexGroups` and `roundCorners({ radius })`. `m.Rectangle({ gridXstep, gridYstep })` draws grid lines. `square.sideLength` can be read and set.
- Other shapes: `m.Sector`, `m.Annulus`, `m.ArcPolygon`, `m.ArcPolygonFromArcs`, `m.TangentialArc`, `m.TangentLine`, `m.Elbow`, `m.AnnotationDot`, `m.LabeledDot`, `m.Cross`, `m.Underline` and `m.TipableVMobject`. `m.SurroundingRectangle` and `m.BackgroundRectangle` take one or more mobjects, `buff` (a number or `[x, y]`) and `cornerRadius`.
- Labels: `m.Label(label)`, `m.LabeledLine(label, { start, end, labelPosition })`, `m.LabeledArrow` and `m.LabeledPolygram(...groups, { label })`. A string label becomes a `MathTex`. `labelConfig`, `boxConfig` and `frameConfig` set its text, its box and its frame.
- Boolean operations: `m.Union(...mobs)`, `m.Intersection(...mobs)`, `m.Difference(a, b)` and `m.Exclusion(a, b)` make a new shape. They use Skia's path operations, as Manim does, so the points and their order are Manim's: the same start corner and the same closing curve of length zero. A `Transform` from or to one moves as in Manim.
- Curves of functions: `m.ParametricFunction((t) => [x, y], { tRange, discontinuities, useSmoothing })`, `m.FunctionGraph((x) => y, { xRange })` and `m.ImplicitFunction((x, y) => value, { xRange, yRange })`.

```ts
const loop = m.CurvedArrow(a.getRight(), b.getLeft(), { angle: -m.TAU / 4 });
const bent = m.Arrow(m.LEFT, m.RIGHT, { pathArc: m.PI / 3, tipShape: m.StealthTip });
const corner = m.RightAngle(m.Line(m.ORIGIN, m.RIGHT), m.Line(m.ORIGIN, m.UP), { length: 0.3 });
const lens = m.Intersection(m.Circle().shift(m.LEFT), m.Circle().shift(m.RIGHT), { fillOpacity: 1 });
const wave = m.FunctionGraph((x) => Math.sin(x), { xRange: [-m.PI, m.PI] });
```

## Fades and groups

Every animation takes Manim's options: `rateFunc`, `lagRatio`, `runTime`, `reverseRateFunction`, `name`, `remover`, `suspendMobjectUpdating` and `introducer`. `lagRatio` staggers the parts of the mobject. In a fade, a transform and `.animate`, the default 0 moves all the parts together. Refer to [Run times](#run-times) for `runTime`.

| Call | Options |
| --- | --- |
| `m.FadeIn(...mobs, opts)` | One or more mobjects. Several mobjects fade in as one group. `shift`: a vector. The mobject starts at its place minus `shift`, and moves to its place. `scale`: the size at the start, as a factor. The rate function is `smooth` by default. A mobject built hidden as a whole (`setOpacity(0)`) is revealed and ends at full opacity; a visible composite ends exactly as built (a member hidden inside it — a label hidden in place, an outline counterpart at opacity 0, a subgroup not drawn — stays hidden; fade that part in itself to reveal it); a mobject at any opacity above 0 ends at its own opacity, as in Manim. |
| `m.FadeOut(...mobs, opts)` | One or more mobjects. Several mobjects fade out as one group. `shift`: a vector. The mobject moves by `shift` while it fades. `scale`: the size at the end, as a factor. `targetPosition`: a point. The mobject moves its center to the point while it fades. At the end, the mobject is off the stage. |
| `m.LaggedStart(...animations, opts)` | `lagRatio`: each animation starts when the one before it is this fraction done. The default is 0.05, as in Manim. `rateFunc`: the rate of the whole group. The default is `linear`. |
| `m.AnimationGroup(...animations, opts)` | As `LaggedStart`, with `lagRatio` 0 by default: all together. |

`m.Unwrite(mob, { reverse })` is `m.Write` backwards: the rate function runs from 1 to 0. With `reverse: true` (the default) the last part goes first, and at the end the mobject is off the stage. `reverse: false` starts at the first part, and at the end the mobject stays on the stage with no points, as in Manim.

### Rate functions

A rate function is a function `(t: number) => number`, as in Manim CE: it changes the linear progress `t` (0 to 1) into the eased progress. Give a built-in one, such as `m.smooth` or `m.easeOutBounce`, or your own function, to `rateFunc` or `setRateFunc`. The built-in ones are Manim's `rate_functions`, in camelCase: `linear`, `smooth`, `rushInto`, `rushFrom`, `slowInto`, `doubleSmooth`, `thereAndBack`, `thereAndBackWithPause`, `smoothstep`, `smootherstep`, `smoothererstep`, `runningStart`, `wiggle`, `lingering`, `exponentialDecay`, and the `ease*` family (`easeInSine` … `easeInOutBounce`: `In`, `Out` and `InOut` of `Sine`, `Quad`, `Cubic`, `Quart`, `Quint`, `Expo`, `Circ`, `Back`, `Elastic` and `Bounce`). Manim's extra arguments come after `t`, with Manim's defaults: `m.smooth(t, inflection)` (10), also for `rushInto`, `rushFrom` and `thereAndBack`, `m.thereAndBackWithPause(t, pauseRatio)` (1/3), `m.runningStart(t, pullFactor)` (-0.5), `m.wiggle(t, wiggles)` (2) and `m.exponentialDecay(t, halfLife)` (0.1). An animation calls a rate function with `t` only: for another value, give a function, such as `(t) => m.smooth(t, 4)`. `m.notQuiteThere(func, proportion)` and `m.squishRateFunc(func, a, b)` make a rate function from another. A function that throws, or that returns a value that is not a finite number, is an error at the line of the play.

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

The options and defaults are Manim CE's. The default colour is `m.PURE_YELLOW` (`#FFFF00`), as in Manim.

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
    this.mobject?.become(this.startingMobject!).rotate(this.rateFunc(alpha) * m.PI);
  }
}
const spin = new Spin(square, { runTime: 2 });
const nudge = m.ApplyMethod(square.shift, m.RIGHT);
const counting = m.ChangeDecimalToValue(m.DecimalNumber(0), 100);
const typing = m.TypeWithCursor(m.Text("hello"), m.Rectangle({ width: 0.05, height: 0.5 }));
```

## Run times

In a chapter move, the run times below are Manim lengths: the engine scales them to the timing of the `show`. Refer to [How long a move takes](./chapters.md#how-long-a-move-takes). As Manim's `construct()`, the function of a move runs one time. An updater with `dt` runs on the real clock in a move, unless it has `{ clock: "move" }`: refer to [Updaters in a move](./chapters.md#updaters-in-a-move).

Outside a move (the card of a kit), run times are seconds, as in Manim CE. The Manim parity tests run there.

- `runTime` is an option of each animation. An animation with no `runTime` has Manim's default: 1 second, except `Write` (1 second, or 2 seconds when the mobject has 15 or more parts with points), `DrawBorderThenFill` (2 seconds) and `Wiggle` (2 seconds).
- `s.play(...animations, { runTime })` sets the run time of every animation of the play, also of the animations that have their own. Without it, the play ends when its longest animation ends. It is a number above 0.
- `s.play(...animations, { rateFunc, lagRatio })` sets the rate function and the lag ratio of every animation of the play, as in Manim. Also in a move.
- `s.wait(seconds)` holds the picture (default 1 second). In a move, the seconds are a number above 0.
- `AnimationGroup` plays each animation for its own run time. The group is as long as its longest animation.
- `LaggedStart(...animations, { lagRatio })` starts each animation when the one before it is `lagRatio` done (default 0.05). The group ends when its last animation ends.
- `Succession` plays the animations one after another, each for its own run time. `m.Wait(runTime)` (default 1) is an animation that changes nothing: a pause in a `Succession`.
- A `runTime` on a group stretches the whole group to that time. The parts keep their proportions.

```ts
const bars = [m.GrowFromEdge(a, m.DOWN, { runTime: 2 }), m.GrowFromEdge(b, m.DOWN, { runTime: 0.5 })];
// 2 Manim seconds: the bar of `a` fills the part, the bar of `b` takes a quarter of it, and the label half of it.
s.play(m.AnimationGroup(...bars), m.FadeIn(label));
// 1 Manim second: half the Manim length of the play before it.
s.wait();
// 2 Manim seconds: the fade and the flash each take a quarter of the part, and the pause half of it.
s.play(m.Succession(m.FadeIn(c, { runTime: 0.5 }), m.Wait(1), m.Indicate(c, { runTime: 0.5 })));
```

## Text layouts

- `m.Text(text, opts)` takes Manim's options: `font`, `fontSize`, `color`, `fillOpacity`, `strokeWidth`, `lineSpacing`, `slant` (`"ITALIC"` or `"OBLIQUE"`), `weight` (`m.BOLD`, another Pango name such as `m.MEDIUM`, or a number from 1 to 1000), `t2c`, `t2s`, `t2w`, `t2g` (a list of colours for each key), `gradient`, `tabWidth`, `height` and `width`. Each `t2*` key is a substring or a slice `"[start:end]"`.
- `font` is a family name, as Manim's `font`: `"Monospace"` (the family of the mono role: the theme's `monoFont`, JetBrains Mono by default, where every glyph has the same advance), `"Nunito Sans"` (the house font), `"JetBrains Mono"`, or a family of the video's fonts (refer to [Fonts](#fonts)). With no `font`, a text gets the font of its `role`: `"body"` (the default), `"heading"` or `"mono"`; with no `weight`, it gets the weight of its role. A family that does not exist, or a weight or an italic that the family has no face for, is an error at the call.

```ts
// A monospaced setting: the glyphs of the name are the first 24 submobjects.
const setting = m.Text("classification_objective = did_win", { font: "Monospace", fontSize: 28 });
const name = m.Underline(m.VGroup(...setting.submobjects.slice(0, 24)));
```
- `m.MarkupText(text, opts)` takes Pango markup: `<b>`, `<i>`, `<span foreground="#…" weight="…" style="…">` and Manim's `<gradient from="#…" to="#…">`, with `&lt;`, `&gt;`, `&amp;`, `&quot;` and `&apos;`. Its options are those of `Text`.
- `m.Paragraph(...lines, { alignment, ...textOptions })`: line `i` is `paragraph[i]`, a VGroup of its glyphs. `alignment` is `"left"`, `"center"` or `"right"`.
- `m.BulletedList(...items, { buff, dotScaleFactor, dotBuff })` is a `Tex` with a dot before each item. `fadeAllBut(indexOrString, opacity)` fades the other items.
- `m.Title(...parts, { includeUnderline, matchUnderlineWidthToText, underlineBuff })` is a `Tex` at the top edge, with `underline`.
- `m.SingleStringMathTex(tex, { fontSize, color, height, organizeLeftToRight })` is one `MathTex` part.
- `m.Variable(value, label, { varType, numDecimalPlaces })` has `label`, `value` and `tracker`. Animate `variable.tracker` to change the number.
- `MathTex` and `Tex` also have `setOpacityByTex(tex, opacity, remainingOpacity)`, `sortAlphabetically()` and `getTexString()`.

```ts
const steps = m.Paragraph("Borrow", "Lend at a margin", { alignment: "center", fontSize: 32 });
const note = m.MarkupText('A <b>bank</b> <span foreground="#FFFF00">lends</span>');
const list = m.BulletedList("Deposits", "Loans", "Reserves");
const rate = m.Variable(0.05, "r", { numDecimalPlaces: 2 });
const shift = rate.tracker.animate.setValue(0.07);
```

## Tables and matrices

- `m.Table(rows, opts)` takes Manim's options: `rowLabels`, `colLabels`, `topLeftEntry`, `vBuff`, `hBuff`, `includeOuterLines`, `includeInnerLines`, `addBackgroundRectanglesToEntries`, `entriesBackgroundColor`, `includeBackgroundRectangle`, `backgroundRectangleColor`, `elementToMobject` (a `Paragraph` by default), `elementToMobjectConfig`, `arrangeInGridConfig` (`cellAlignment`, `rowAlignments`, `colAlignments`, `rowHeights`, `colWidths`) and `lineConfig`. `m.MathTable`, `m.MobjectTable`, `m.IntegerTable` and `m.DecimalTable` change `elementToMobject`.
- A table has `getRows()`, `getColumns()`, `getEntries(pos)`, `getEntriesWithoutLabels(pos)`, `getRowLabels()`, `getColLabels()`, `getLabels()`, `getHorizontalLines()`, `getVerticalLines()`, `setRowColors(...)`, `setColumnColors(...)`, `getCell(pos, style)`, `getHighlightedCell(pos, color)`, `addHighlightedCell(pos, color)`, `addBackgroundToEntries(color)` and `create(opts)` (an animation). A position is `[row, column]`, from 1, labels included.
- `m.Matrix(rows, opts)` takes `vBuff`, `hBuff`, `bracketHBuff`, `bracketVBuff`, `addBackgroundRectanglesToEntries`, `includeBackgroundRectangle`, `elementToMobject` (a `MathTex`), `elementToMobjectConfig`, `elementAlignmentCorner`, `leftBracket`, `rightBracket`, `stretchBrackets` and `bracketConfig`. `m.DecimalMatrix`, `m.IntegerMatrix` and `m.MobjectMatrix` change `elementToMobject`. A matrix has `getRows()`, `getColumns()`, `setRowColors(...)`, `setColumnColors(...)`, `getEntries()`, `getMobMatrix()`, `getBrackets()` and `addBackgroundToEntries()`.
- `m.matrixToTexString(rows)`, `m.matrixToMobject(rows)` and `m.getDetText(matrix, { determinant, backgroundRect, initialScaleFactor })` work as in Manim.

```ts
const table = m.Table([["1", "2"], ["3", "4"]], { colLabels: [m.Text("a"), m.Text("b")], includeOuterLines: true });
table.addHighlightedCell([2, 1], m.YELLOW);
const draw = table.create();
const matrix = m.IntegerMatrix([[1, 0], [0, 1]]).setColumnColors(m.YELLOW);
const det = m.getDetText(matrix, { determinant: 1 });
```

## Groups, points and helpers

- `m.Group(...mobs)` is a `VGroup`: aula draws every mobject as vectors.
- `m.VDict(entries, { showKeys })` takes an object or `[key, mobject]` pairs. `get(key)` and `set(key, mob)` are Manim's `vdict[key]`. It has `add(entries)`, `remove(key)`, `has(key)`, `getAllSubmobjects()`, `addKeyValuePair(key, mob)` and `submobDict`.
- `m.VectorizedPoint(location, opts)` is one invisible point with `getLocation()` and `setLocation(point)`. Its `width` and `height` are `artificialWidth` and `artificialHeight` (0.01).
- `m.CurvesAsSubmobjects(mob)` has one submobject for each cubic curve of `mob`.
- `m.DashedVMobject(mob, { numDashes, dashedRatio, dashOffset, equalLengths })` works as in Manim.
- `m.ScreenRectangle({ aspectRatio, height })` (16:9, 4 high) has `aspectRatio`. `m.FullScreenRectangle()` is as high as the frame.
- `m.ComplexValueTracker(value)` holds a complex number as `[re, im]`. It has `getValue`, `setValue`, `incrementValue` and `animate`. `ValueTracker` also has `interpolate(a, b, alpha)`.
- `m.indexLabels(mob, { labelHeight, backgroundStrokeWidth, backgroundStrokeColor })` puts the index of each submobject on it. `m.printFamily(mob)` returns the tree of `mob` as text.

## Formulas

`m.MathTex` (math mode) and `m.Tex` (text mode, math between `$` signs) take Manim's arguments and options: the LaTeX strings, `fontSize`, `color`, `argSeparator`, `substringsToIsolate` and `texToColorMap`. Each argument and each `{{ … }}` group is a part: `formula.submobjects` are the parts, and the submobjects of a part are its glyphs. `texStrings` has the LaTeX of each part. An isolated substring (`substringsToIsolate`, the keys of `texToColorMap`) does not make a part, as in Manim: its glyphs stay in their part, and a group that is not in the tree holds the same glyphs (Manim's `id_to_vgroup_dict`). `m.MathTex("x + y = z", { substringsToIsolate: ["x", "z"] })` has 1 part, its `[0][0]` is the glyph `x`, and `getPartByTex("x")` gives the group that holds that glyph.

- `getPartByTex`, `setColorByTex`, `setOpacityByTex`, `setColorByTexToColorMap` and `indexOfPart` work as in Manim. They find the parts and the isolated substrings: one matches when its LaTeX is the text, so `"c"` does not match the part `"c^2"`. `getPartByTex` gives the first that matches (each part, then the isolated substrings in it), or `undefined`. The others change every one that matches.
- `m.TransformMatchingTex(a, b)` matches the parts by their LaTeX, as Manim does. All the parts of `a` with one LaTeX make one group, and it morphs into the group of the parts of `b` with that LaTeX: two `x` parts can become three. The parts of `a` with no match move to the centre of the parts of `b` with no match (to the origin when there are none) while they fade out, and the parts of `b` with no match fade in where they are. `transformMismatches: true` morphs the parts with no match into each other instead, and `fadeTransformMismatches: true` fades them into each other piece by piece (`FadeTransformPieces`). `keyMap: { "+": "-" }` pairs the parts of `a` with one key and the parts of `b` with another key, and they also `FadeTransformPieces`. At the end, the parts of `a` are as they were before the animation, and `b` takes the place of `a`.
- `m.TransformMatchingShapes(a, b)` does the same for any two mobjects, with the shape as the key: two members with points match when their points are the same after each is centred, scaled to height 1 and rounded to 3 decimals. The glyphs of `Text` are such members, so `TransformMatchingShapes(m.Text("listen"), m.Text("silent"))` moves the letters.

```ts
const pythagoras = m.MathTex("a^2", "+", "b^2", "=", "c^2", { fontSize: 60 });
pythagoras.setColorByTex("c^2", m.YELLOW);
const solved = m.MathTex("c^2", "=", "a^2", "+", "b^2", { fontSize: 60 });
const swap = m.TransformMatchingTex(pythagoras, solved, { pathArc: m.PI / 2 });
const words = m.Tex("the area is $\\pi r^2$");
const named = m.MathTex("{{E}} = {{m}}{{c^2}}").getPartByTex("c^2");
const x = m.MathTex("x + y = z", { texToColorMap: { x: m.YELLOW } }).getPartByTex("x");
```

You do not install TeX. The glyphs are ordinary shapes, so every animation works on them. aula knows the TeX packages `base`, `ams`, `boldsymbol`, `braket`, `cancel`, `cases`, `centernot`, `extpfeil`, `gensymb`, `html`, `mathtools`, `mhchem`, `newcommand`, `physics`, `textmacros` and `upgreek`. Each part must be LaTeX that parses alone. LaTeX that does not parse, or a character that the TeX font does not have, is an error at the chapter line.

## Code

`m.Code` shows source code with syntax highlighting. It takes Manim's options in camelCase: `codeString`, `language`, `formatterStyle`, `tabWidth`, `addLineNumbers`, `lineNumbersFrom`, `background` (`"rectangle"` or `"window"`), `backgroundConfig` (`buff`, `fillColor`, `fillOpacity`, `strokeColor`, `strokeWidth`, `cornerRadius`) and `paragraphConfig` (`fontSize`, `lineSpacing`).

- `code.codeLines.submobjects[i]` is line `i` (from 0). The submobjects of a line are its characters, without the whitespace. Use a line or a character as a part: highlight it, fade it or transform it.
- `code.lineNumbers` has one submobject for each line, or is undefined without line numbers. `code.background` is the panel.
- `language` is a language name or a file extension that [bat](https://github.com/sharkdp/bat) knows, for example `typescript` (`ts`), `rust` (`rs`), `python` (`py`), `json` or `bash` (`sh`, `shell`). With no `language`, the code is plain text.
- `formatterStyle` is `"dark"` (the default: bat's One Half Dark) or `"light"` (One Half Light). The panel colours come from the style.
- Code that does not parse is not an error: aula colours what it parses. A `language` with no grammar is an error at the line of the `Code` call. The message lists the grammars.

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

## The video: `AulaVideo`

The `index.ts` of a video folder has `export default AulaVideo({ … })` (refer to [Getting started](./getting-started.md#make-a-first-video)). Its fields:

| Field | What it gives |
| --- | --- |
| `id` | Required. The name of the video: its URL, its line in `aula check` and its `--video` name. Lowercase letters and digits, in words joined by one `-`, such as `"first-video"`. A missing or bad id is an error at the `AulaVideo` call. The author owns the stability of the URL: aula never makes, changes or suggests an id, and has no redirect. |
| `music` | Required. The music bed under the narration: `{ seed: "…" }` for aula's music, or `false` for no music. Refer to [Narration](./narration.md#the-music-bed). |
| `title` | The title card (chapter 0), spoken first: a ``say`…` ``, as each text that the narrator speaks ([ADR 07](../adr/07-spoken-text-is-say.md)). A plain string is a type error, and an error at the line of the call with the fix: ``AulaVideo: write title: say`…`, not a string``. aula derives no name from it, and titles can repeat. The title card shows the written text, and the narrator speaks the reading of each `pronounce`. Refer to [Narration](./narration.md#a-reading-that-depends-on-the-context). |
| `storyboard` | The storyboard header: recurring objects, symbols and colour rules. Optional. |
| `base` | Optional. The base theme of the video (#1402): its part of a theme (`m.ThemePart`) over `m.theme` and under the `theme` parts, as `method()` of `@beff/aula-method` or a base theme of one's own. The nearest `base` applies: the video's, else the nearest series above it. `base: {}` uses only the core. Refer to [Kits](./kits.md#the-base-theme-and-the-two-contracts). |
| `theme` | The house style of the video: its part of a theme (`m.ThemePart`), over the parts of its series, the `base` and `m.theme`. `picture` has the colour of the frame, the ink (the colour of a text and a shape that gives none), the colours, the sizes and the fonts of the chrome, the font files ([Fonts](#fonts)) and the card ([Kits](./kits.md#replace-the-card)); `narration` has the narrator ([Narration](./narration.md#voices)), the two pauses ([Narration](./narration.md#pauses)) and the lexicon ([Narration](./narration.md#the-video-lexicon)); `captions` and `page` are the defaults of the player. Refer to [Kits](./kits.md#themes) for each field and its default. |
| `draft` | A video that is not complete. `aula check`, `aula web` and `aula site` skip it unless you pass `--include-drafts`. The default is false. Refer to [Web app](./web.md#draft-videos). |
| `warningsAreErrors` | Optional (#1409). Whether `aula check` reports each warning of the video as an error: a finding of a rule of the theme or of a kit (`s.warn`) prints as `error[<code>]`, counts as an error in the count line and makes the exit code 1 (`check --json` gives `severity: "error"`). The nearest value applies: the video's, else the nearest series above it. The default is false. A note (a word whose reading is not clear) is not a warning and does not change, and a rule that is off gives no finding. Only `aula check` changes: `timeline`, `preview` and `export` keep the warnings as warnings. Refer to [CLI](./cli.md#check). |
| `chapters` | The chapters, in order: the default exports of their chapter modules. Each chapter has a required `id` (`AulaChapter({ id, … })`): the chapter name of the commands, with the rule of the video id, and not `title`. Two chapters of one video with one id are an error that names both. |

```ts
export default AulaVideo({
  id: "inside-the-rust-engine",
  title: say`Inside the Rust Engine`,
  music: { seed: "inside-the-rust-engine" },
  theme: m.mergeTheme(theme, {
    narration: { lexicon: { aula: { say: "ow la", phonemes: { aula: "ˈWlə" } } } },
  }),
  chapters,
});
```

A video with no `music`, with `music: {}` or with an empty seed does not compile, and `AulaVideo` gives the same error at run time.

### Fonts

The font files are in `theme.picture.fonts`: a kit, a series and a video each give their files, and the files add up (for one family, weight and style, the nearest file wins). Each file is a TTF or OTF file, and is one face of a family: a `family` name, a `file` (an [imported file](#files): a kit imports and ships its fonts), a `weight` (a Pango name or a number) and a `style` (`"normal"`, the default, or `"italic"`). A static file has the weight 400 when it gives none. A variable file (a `wght` axis) gives every weight of its axis when it gives none, and only its `weight` when it gives one; an `ital` or `slnt` axis gives its italic faces. aula does not read WOFF, WOFF2 or TTC files: convert a WOFF2 file to TTF or OTF, or download the TTF file of the font.

A text names a family in `font`, and `weight` picks the face of that exact weight. An italic text (`slant: m.ITALIC`, `t2s`, `<i>`, `\textit`) needs the italic face of its weight: a family of the video with no italic face is an error at the text. `slant: m.OBLIQUE` asks for a faux italic, a slanted copy of the upright face. The built-in families have no italic face, so their italic is the faux italic.

`theme.picture` sets the font and the weight of each role. A text that gives no `font` gets the font of its role, and a text that gives no `weight` gets the weight of its role. A video that gives a font of its files to all three roles never draws a built-in face:

| Role | Theme fields | The texts of the role | Default weight | Default font |
| --- | --- | --- | --- | --- |
| body | `bodyFont`, `bodyWeight` | Every text that gives no other role: `m.Text`, `m.MarkupText`, `m.Paragraph`, `m.Table` entries, `m.DecimalNumber`, `m.Integer`, the numbers of number lines and axes, the text parts of `m.Tex` and `m.MathTex` (`\text`, `\textbf`, `\textit`, and so `m.Title`, `m.BulletedList`, the names of `m.BarChart`, and labels such as `getXAxisLabel("\\text{time}")`), the kicker and the docked chapter number. | 400 | Nunito Sans |
| heading | `headingFont`, `headingWeight` | The big heading of the title card and the chapter cards, and the docked heading. A text joins it with `role: "heading"`. | 700 | Nunito Sans |
| mono | `monoFont`, `monoWeight` | `m.Code`, `\texttt` in `m.Tex`, and every text with `font: "Monospace"` or `role: "mono"`. | 400 | JetBrains Mono |

`m.DecimalNumber`, `m.Integer`, `decimalNumberConfig` of a number line, and `paragraphConfig` of `m.Code` take `font`, `role`, `weight` and `slant` too. `"Monospace"` is the name of the mono role; `"JetBrains Mono"` and `"Nunito Sans"` are the built-in families, and a text that names one of them gets it.

```ts
import poppins from "./fonts/Poppins-SemiBold.ttf";
import inter from "./fonts/Inter[wght].ttf";
import interItalic from "./fonts/Inter-Italic[wght].ttf";
import jetbrains from "./fonts/JetBrainsMonoNL-Regular.ttf";

export default AulaVideo({
  id: "brand-video",
  title: say`Brand Video`,
  music: false,
  theme: m.mergeTheme(theme, {
    picture: {
      headingFont: "Poppins",
      headingWeight: 600,
      bodyFont: "Inter",
      monoFont: "JetBrains Mono NL",
      fonts: [
        { family: "Poppins", weight: 600, file: poppins },
        { family: "Inter", file: inter },
        { family: "Inter", style: "italic", file: interItalic },
        { family: "JetBrains Mono NL", file: jetbrains },
      ],
    },
  }),
  chapters,
});
```

One resolver (`crates/aula-core/src/fonts.rs`) gives the face of every text that the engine shapes or measures, in the web app, in `aula export` and in `aula check`: the `font` of the text, else the theme font of its role. No other code reads a built-in face. In `m.Tex` and `m.MathTex`, MathJax lays out the formula and draws the math with its TeX font (a text font has no math glyphs); the engine draws the text parts.

A text keeps the fonts that were set when it was made. The fonts of the video are set only while a chapter runs, so make each text in the timeline of a chapter (or in a function that they call), not at the top of a module: a chapter of a video with fonts refuses a text made outside it (`text-outside-chapter`).

`aula web`, `aula site` and `aula export` use the same bytes of each file, so the player and the MP4 have the same glyphs. Check the licence of a font before you add it to a video. `aula check` reports a file that is missing, too large or not a TTF or OTF font, and two files for one face, at the `AulaVideo` call. It reports a role whose font has no face of the role's weight at the `AulaVideo` call. It measures each text in the face that the resolver gives it. A face of the video has no fallback: `aula check` reports an error for each character that it has no glyph for (`no glyph for …`), so `aula export` stops instead of shipping a box. The captions are not engine text: the player draws them with the page's font, and the MP4 has them as a subtitle track (`mov_text`) that the video player draws.

## A series: `AulaSeries`

A group of videos is a series, with one house style. Its `index.ts` has `export default AulaSeries({ … })`. It lists everything it plays: it imports each video and each nested series, and puts them in `videos`, in order. A series in a series is a section with a heading in the web app. Refer to [Web app](./web.md#the-order-of-the-videos).

```ts
import { AulaSeries } from "@beff/aula";
import startHere from "./start-here/index.ts";
import nextSteps from "./next-steps/index.ts";

export default AulaSeries({
  id: "course",
  title: "A Course",
  theme: { narration: { narrator: "phonon/maeve" } },
  videos: [startHere, nextSteps],
});
```

| Field | What it gives |
| --- | --- |
| `id` | Required. The same rule as the `id` of a video. Two series of one `videos` list with one id are an error that names both. |
| `title` | Required. The title of the site, or the heading of the section. A display string only. |
| `videos` | Required. Videos and nested series, in order: default exports of `AulaVideo` and `AulaSeries`. |
| `theme` | Optional. The part of a theme of its videos (`m.ThemePart`). A string `path` of `theme.picture.fonts` starts at the folder of the series file. |
| `base` | Optional. The base theme of its videos (#1402): its part of a theme (`m.ThemePart`) over `m.theme` and under the `theme` parts, as `method()` of `@beff/aula-method` at a series root. The nearest `base` applies: a video's own, else the nearest series above it. Refer to [Kits](./kits.md#the-base-theme-and-the-two-contracts). |
| `warningsAreErrors` | Optional (#1409). Whether `aula check` reports each warning of its videos as an error (see the `warningsAreErrors` field of a video). The nearest value applies: a video's own, else the nearest series above it that gives one. A series root writes it one time for all its videos. The default is false. |

A series has no other field. The theme of a video is `m.theme`, then the nearest `base`, then the part of each series from the root down, then the part of the video: for each field, the nearest part that gives it wins, and the font files, the words of the lexicon and the rules (`ruleSet`) add up ([Kits](./kits.md#themes)). A video that a command runs from its own folder uses only its own base and its own part; when an `aula.json` above that folder declares another root, the command refuses instead (`error[not-root]`, refer to [CLI](./cli.md#arguments)) and the video is selected on the root with `--video <id>`. Two videos of one series with one id, or one video two times, are an error.

## The three values

`AulaVideo`, `AulaSeries` and `AulaChapter` are plain functions. Call them with no `new`. Each checks its fields and returns a plain object with a tag: `_tag` is `"AulaVideo"`, `"AulaSeries"` or `"AulaChapter"`. The object has no class, no method and no symbol key. The same name is the type of that object.

aula recognizes a value only by its tag. `isAulaVideo`, `isAulaSeries` and `isAulaChapter` of `@beff/aula` check the tag and nothing else. So a copy of a value (a spread) is still the same kind of value. An entry of `videos` that is not a video or a series is an error at its index: `AulaSeries: videos[2] is not an AulaVideo or an AulaSeries`. An entry of `chapters` that is not a chapter is an error at its index: `AulaVideo: chapters[1] is not an AulaChapter`. An `index.ts` whose default export is neither is an error: `the default export of index.ts is not an AulaVideo or an AulaSeries`.

## What `m` has

| Kind | Names |
| --- | --- |
| Shapes | `Angle`, `AnnotationDot`, `AnnularSector`, `Annulus`, `Arc`, `ArcBetweenPoints`, `ArcBrace`, `ArcPolygon`, `ArcPolygonFromArcs`, `Arrow`, `BackgroundRectangle`, `Brace`, `BraceBetweenPoints`, `BraceLabel`, `BraceText`, `Circle`, `ConvexHull`, `Cross`, `CubicBezier`, `CurvedArrow`, `CurvedDoubleArrow`, `Cutout`, `DashedLine`, `DashedVMobject`, `Difference`, `Dot`, `DoubleArrow`, `Elbow`, `Ellipse`, `Exclusion`, `FullScreenRectangle`, `FunctionGraph`, `ImplicitFunction`, `Intersection`, `Label`, `LabeledArrow`, `LabeledDot`, `LabeledLine`, `LabeledPolygram`, `Line`, `ParametricFunction`, `Polygon`, `Polygram`, `Rectangle`, `RegularPolygon`, `RegularPolygram`, `RightAngle`, `RoundedRectangle`, `ScreenRectangle`, `Sector`, `Square`, `Star`, `SurroundingRectangle`, `TangentialArc`, `TangentLine`, `TipableVMobject`, `Triangle`, `Underline`, `Union`, `Vector`, `VectorizedPoint` |
| Graphs | `NumberLine`, `UnitInterval`, `LinearBase`, `LogBase`, `CoordinateSystem` (abstract), `Axes`, `NumberPlane`, `ComplexPlane`, `PolarPlane`, `BarChart`, `SampleSpace`, `Graph`, `DiGraph` |
| Fields and point clouds | `VectorField`, `ArrowVectorField`, `StreamLines`, `PMobject`, `Mobject1D`, `Mobject2D`, `PGroup`, `PointCloudDot`, `Point`, `ManimBanner` |
| Tips | `ArrowCircleFilledTip`, `ArrowCircleTip`, `ArrowSquareFilledTip`, `ArrowSquareTip`, `ArrowTip` (abstract: an error), `ArrowTriangleFilledTip`, `ArrowTriangleTip`, `StealthTip` |
| Text and groups | `BulletedList`, `Code`, `CurvesAsSubmobjects`, `DecimalNumber`, `Group`, `Integer`, `MarkupText`, `MathTex`, `Paragraph`, `SingleStringMathTex`, `Tex`, `Text`, `Title`, `Variable`, `VDict`, `VGroup`, `alwaysRedraw` |
| Tables and matrices | `Table`, `MathTable`, `MobjectTable`, `IntegerTable`, `DecimalTable`, `Matrix`, `DecimalMatrix`, `IntegerMatrix`, `MobjectMatrix`, `matrixToTexString`, `matrixToMobject`, `getDetText` |
| Animations | `Add`, `AddTextLetterByLetter`, `AddTextWordByWord`, `AnimationGroup`, `ApplyComplexFunction`, `ApplyFunction`, `ApplyMatrix`, `ApplyMethod`, `ApplyPointwiseFunction`, `ApplyPointwiseFunctionToCenter`, `ApplyWave`, `Blink`, `Broadcast`, `ChangeDecimalToValue`, `ChangeSpeed`, `ChangingDecimal`, `Circumscribe`, `ClockwiseTransform`, `ComplexHomotopy`, `CounterclockwiseTransform`, `Create`, `CyclicReplace`, `DrawBorderThenFill`, `FadeIn`, `FadeOut`, `FadeToColor`, `FadeTransform`, `FadeTransformPieces`, `Flash`, `FocusOn`, `GrowArrow`, `GrowFromCenter`, `GrowFromEdge`, `GrowFromPoint`, `Homotopy`, `Indicate`, `LaggedStart`, `LaggedStartMap`, `MaintainPositionRelativeTo`, `MoveAlongPath`, `MoveToTarget`, `PhaseFlow`, `RemoveTextLetterByLetter`, `ReplacementTransform`, `Restore`, `Rotate`, `Rotating`, `ScaleInPlace`, `ShowIncreasingSubsets`, `ShowPartial`, `ShowPassingFlash`, `ShowPassingFlashWithThinningStrokeWidth`, `ShowSubmobjectsOneByOne`, `ShrinkToCenter`, `SmoothedVectorizedHomotopy`, `SpinInFromNothing`, `SpiralIn`, `Succession`, `Swap`, `Transform`, `TransformAnimations`, `TransformFromCopy`, `TransformMatchingShapes`, `TransformMatchingTex`, `TypeWithCursor`, `Uncreate`, `UntypeWithCursor`, `Unwrite`, `UpdateFromAlphaFunc`, `UpdateFromFunc`, `Wait`, `Wiggle`, `Write` |
| Updaters | `always`, `fAlways`, `alwaysRedraw`, `alwaysShift`, `alwaysRotate`, `turnAnimationIntoUpdater`, `cycleAnimation`, `assertIsMobjectMethod`, `AnimatedBoundary`, `TracedPath` |
| Classes | `Mobject`, `Animation`, `TransformAnimation` (extend them for your own animation), `ValueTracker`, `ComplexValueTracker` |
| Directions | `ORIGIN`, `UP`, `DOWN`, `LEFT`, `RIGHT`, `UL`, `UR`, `DL`, `DR` |
| Constants | `FRAME_WIDTH`, `FRAME_HEIGHT`, `PI`, `TAU`, `DEGREES`, `SMALL_BUFF`, `MED_SMALL_BUFF`, `MED_LARGE_BUFF`, `LARGE_BUFF`, `X_AXIS`, `Y_AXIS`, `START_X`, `START_Y`, the `DEFAULT_*` constants of Manim (`DEFAULT_STROKE_WIDTH`, `DEFAULT_FONT_SIZE`, `DEFAULT_DOT_RADIUS`, …), `SCALE_FACTOR_PER_FONT_POINT`, `LineJointType`, `CapStyleType`, and the weights and slants `NORMAL`, `BOLD`, `ITALIC`, `OBLIQUE`, `THIN`, `ULTRALIGHT`, `LIGHT`, `SEMILIGHT`, `BOOK`, `MEDIUM`, `SEMIBOLD`, `ULTRABOLD`, `HEAVY`, `ULTRAHEAVY` |
| Colours | Manim's palette (`WHITE`, `BLACK`, `YELLOW`, `PURE_YELLOW`, `BLUE`, `BLUE_A` … `BLUE_E`, `GREY`, `LOGO_BLUE`, …), the colour modules `AS2700`, `BS381`, `DVIPSNAMES`, `SVGNAMES`, `X11` and `XKCD` (`m.XKCD.AVOCADO`), `ManimColor`, `HSV`, `RGBA`, `RandomColorGenerator`, `colorToRgb`, `colorToRgba`, `colorToIntRgb`, `colorToIntRgba`, `rgbToColor`, `rgbaToColor`, `rgbToHex`, `hexToRgb`, `invertColor`, `colorGradient`, `interpolateColor`, `averageColor`, `randomColor`, `randomBrightColor` |
| Rate functions | `linear`, `smooth`, `rushInto`, `rushFrom`, `slowInto`, `doubleSmooth`, `thereAndBack`, `thereAndBackWithPause`, `smoothstep`, `smootherstep`, `smoothererstep`, `runningStart`, `notQuiteThere`, `wiggle`, `squishRateFunc`, `lingering`, `exponentialDecay`, and `easeInSine` … `easeInOutBounce` (30 functions). Any `(t: number) => number` is a rate function too. |
| Vector helpers | `add`, `sub`, `mul`, `norm` |
| Bézier helpers | `bezier`, `partialBezierPoints`, `splitBezier`, `subdivideBezier`, `bezierRemap`, `interpolate`, `integerInterpolate`, `mid`, `inverseInterpolate`, `matchInterpolate`, `getSmoothCubicBezierHandlePoints`, `isClosed`, `proportionsAlongBezierCurveForPoint`, `pointLiesOnBezier` |
| Paths | `straightPath`, `pathAlongArc`, `clockwisePath`, `counterclockwisePath`: functions `(startPoints, endPoints, alpha) => points` |
| Number helpers | `binarySearch`, `choose`, `clip`, `sigmoid` |
| Space helpers | `rotateVector`, `rotationAboutZ`, `thickDiagonal`, `angleOfVector`, `angleBetweenVectors`, `normalize`, `compassDirections`, `regularVertices`, `complexToR3`, `R3ToComplex`, `complexFuncToR3Func`, `centerOfMass`, `midpoint`, `findIntersection`, `lineIntersection`, `getWindingNumber`, `shoelace`, `shoelaceDirection`, `cross2d`, `perpendicularBisector` |
| Debug helpers | `indexLabels`, `printFamily` |

Each name has a doc comment, which your editor shows. A name that `m` does not have is an error: `tsc` and `oxlint` find it.

## Limits

The engine is WebAssembly (wasm32): it has 4 GB of memory and a small stack. Six limits stop a scene before it breaks the engine. Each is a constant, with no setting. A scene over a limit gets an error at the call that goes over it, with the size found, the limit and the fix. `aula check` and `aula preview` print it. The limits are far above real chapters.

| Limit | Value | Where | Error | Fix |
| --- | --- | --- | --- | --- |
| Depth of nested groups | 500 | `m.VGroup(...)` and `add` | `this VGroup is nested 501 levels deep; the limit is 500` | Add the objects to one group as a flat list; do not put the group in a new group at each step of a loop. |
| Depth of nested animations | 100 | `m.AnimationGroup`, `m.Succession`, `m.LaggedStart` | `these animations are nested 101 levels deep; the limit is 100` | Give the animations to one `Succession` or one `AnimationGroup` as a flat list. |
| Curves of one object | 100 000 | `m.Polygon`, `setPoints`, `setPointsAsCorners`, `setPointsSmoothly` | `this VMobject has 100 001 curves; the limit is 100 000` | Draw fewer points: the frame is 854 pixels wide, and more points than pixels do not show. |
| Shapes in one frame | 20 000 (the chapter card and the docked heading do not count) | the `s.play`, `s.wait` or `s.fadeAll` that shows them | `this move shows 20 001 shapes at one time; the limit is 20 000` | Draw many small marks as one object: one path (`m.VMobject().setPointsAsCorners(points)`), or one path with many parts. |
| Tokens of one narration text | 4 096 (words and marks, as the tagger splits them) | the `paragraph` (its longest `say` is named too), the `heading` or the title | `this paragraph is too long to narrate: "It starts here, word word word word word…" has 4 203 words and 4 204 tokens (words and marks); the narrator reads at most 4 096 tokens at one time` | Split the paragraph into shorter ones: each paragraph is one narration cue. Make a heading or a title shorter. |
| Recording of one chapter | 1 GiB of outlines | the `s.play`, `s.wait` or `s.fadeAll` that goes over | `the recording of this chapter is over 1 GiB at this move: 1 objects change their outline on each of 1 200 frames` | Use fewer objects or fewer points in this move, or make the move shorter. A move that only shifts, scales or fades an object stores no outline for each frame. |

**Objects belong to one pass of one chapter.** `renderChapter`, `readChapter` and `checkChapter` each run the timeline function of the chapter again. When the pass ends, also after an error, the engine frees the chapter and each object that the pass made: the garbage collector of JavaScript does not free the memory of the engine in time. A later use of such an object is the error `<name>: this object was made by a run of a chapter that ended, and the engine freed it`. Make the objects of a chapter in its timeline function, not in a module or in an earlier chapter.

## Differences from Manim CE

- **Narration:** `AulaChapter`, `paragraph`, `say`, `pronounce`, `show` and `embed` are new (refer to [Chapters](./chapters.md#the-calls)). There is no `construct` method: each move is a function of `s`, the scene (`m.Scene`), as `self` in Manim.
- **`s.fadeAll({ keep })`** fades out everything except the docked heading and `keep`, in 0.5 seconds outside a move. In a move, its Manim length is 1, as Manim's `self.play(*[FadeOut(mob) for mob in self.mobjects])`. It has no other option. Manim's `clear` removes it with no animation.
- **Points** have two dimensions.
- **Colours** are `"#RRGGBB"` strings: `m.BLUE` is `"#58C4DD"`, not a `ManimColor`. Every shape takes such a string. `m.ManimColor(value, alpha)` and `m.HSV` have Manim's methods (`darker`, `lighter`, `interpolate`, `toRgb`, …); `toHex()` gives the string for a shape. The colour functions (`interpolateColor`, `averageColor`, `colorGradient`, `invertColor`, `rgbToColor`, `rgbaToColor`, `randomColor`, `randomBrightColor`) give the string, not a `ManimColor`. A list `[r, g, b]` is from 0 to 1 when no number is above 1, else from 0 to 255: JavaScript has no separate integers, so `[1, 1, 1]` is white. `ManimColor.equals(other)` is Manim's `==`.
- **Random colours** come from a seeded generator, not from Python's `random`. With no seed, the seed is 0, so each build of a video has the same colours.
- **Space helpers** use points with two numbers. `m.rotationAboutZ` gives a 2 × 2 matrix. A complex number is `[re, im]` (`m.Complex`). `m.regularVertices(n, { radius, startAngle })` takes Manim's keyword arguments in one object.
- **Numbers:** `DecimalNumber`, `Integer` and the numbers of `NumberLine` are text of the body role (the house font unless the theme or the number gives a font), not `MathTex`. The `unit` is plain text right after the number (`" kg"`, `"%"`), not LaTeX. There is no `mob_class`, `show_ellipsis`, `digit_buff_per_font_unit`, `unit_buff_per_font_unit` or `include_background_rectangle`.
- **Graphs:** `plot` takes no `discontinuities`; use `m.ParametricFunction`. `useVectorized` has no effect. With `colorscale`, each curve between two samples has one colour, from the value at its start; Manim's Cairo renderer draws a gradient. `plotImplicitCurve` uses a uniform grid. `inputToGraphPoint` of a mobject that `plot` did not make finds the point by bisection on its path. The `"planar"` layout of `Graph` is an error: give the positions. aula computes the layouts itself, with no networkx, so the positions are not the same as in Manim; `"spring"`, `"kamada_kawai"` and `"random"` give the same positions in each build.
- **`getVector`:** `NumberPlane.getVector(coords)` and `ArrowVectorField.getVector(point)` make an arrow, as in Manim. With no argument, they give the vector of the own path, as `getVector()` of every Mobject.
- **Vector fields:** a function that gives a vector that is not finite gives a zero vector, with no warning. Each stream line has one colour, the colour of the field at its middle anchor; Manim colours the lines by the field at each pixel. The noise of the start points and the order of `create` come from a seeded generator, not NumPy's, so they differ from Manim but are the same in each build.
- **Point clouds:** each point is a filled square, as Manim's Cairo camera draws it. The points of one colour, in a row, are one path, so `submobjects` of a cloud are these runs of points, then its sub-clouds.
- **`ManimBanner`:** `create` spirals the shapes in as Manim's `SpiralIn` does, inside the animation. The letters are Manim's SVG paths.
- **Text:** `slant: "ITALIC"` slants the glyphs of the house font: it has no italic face. In the house font, a weight from `m.SEMIBOLD` (600) up uses the semibold face; a lighter weight uses the regular face. A video font needs a face of the exact weight, and an italic text an italic face (`"OBLIQUE"` slants the upright face). `font` takes the built-in families and the video's fonts, not the fonts of the system. `lineSpacing` (not -1) puts the baselines `(1 + lineSpacing) / 1.3` times the font's spacing apart. `MarkupText` takes only `<b>`, `<i>`, `<span>` (`foreground`, `fgcolor`, `color`, `weight`, `style`) and `<gradient>`, and its colours are `#RRGGBB`. Another tag is an error.
- **`printFamily`** returns the text. Print it with `console.log`. Each `indexLabels` label is a VGroup of an outline and the `Integer`, because aula has no background stroke.
- **`ComplexValueTracker`** holds `[re, im]`: JavaScript has no complex numbers.
- **`BraceLabel.shiftBrace`** replaces the brace in the group. In Manim, the old brace stays in the group.
- **`Group`** is a `VGroup`, and `VDict` gives `vdict[key]` as `get(key)` and `set(key, value)`.
- **Text** uses the house font, Nunito Sans, unless it gives a `font` or the theme gives a font for its role ([Fonts](#fonts)). A character that the house font lacks (the IPA letters, the Greek letters, four arrows) is drawn with a fallback face, Noto Sans; `aula check` reports an error for a character that no face has (CJK, emoji, or a character that a video font lacks), which would be a box. `Code` uses JetBrains Mono, or the theme's `monoFont`. It has no `code_file` (read the file in the chapter), and `formatterStyle` has two of bat's themes, not the Pygments styles. `MathTex` and `Tex` use MathJax and its TeX font for the math; their text parts (`\text`, the text of `Tex`) are text of the body role. They have no `tex_template` and no `tex_environment`, and `\color` is not available: colour the parts with `setColorByTex`. For lines, put `\begin{aligned} … \end{aligned}` in one part.
- **The chrome** (the title card, the chapter cards and the docked heading) is drawn by the default card, `m.card`, with the `theme` of the video. A theme can give its own card (`theme.picture.card`). Refer to [Kits](./kits.md#replace-the-card).
- **`ImplicitFunction`** looks for the curve on a grid of `2 ** minDepth` cells on each side (at most `maxQuads` cells). Manim makes the grid finer near the curve.
- **`Arc.getArcCenter`** prints no warning when it gives the origin.
- **`tip.length`** of a tip is the length of its vector, as in Manim. It is not the number of submobjects.
- **`BackgroundRectangle.setStyle(fillOpacity)`** takes only the fill opacity, as Manim uses it.
- **Names that are not in Manim** are in [their own table](#names-that-are-not-in-manim).
- **An animation plays one time.** Make a new animation for each `s.play`.
- **`m.Mobject`** is the class of every node and also a function: `m.Mobject()` is an empty Mobject. Every Mobject is also a Manim `VMobject`, with its methods. `m.VMobject()` is an empty Mobject with the `VMobject` options.
- **Points that are not a whole curve** (after `startNewPath`) are not drawn, and a copy does not keep them.
- **A mobject has one fill colour and one stroke colour.** `getFillColors()` and the other list getters give one item. There are no background strokes and no sheen gradients.
- **`setColor()`** with no colour gives `m.PURE_YELLOW`, as in Manim. Its `alpha` option has no effect, as in Manim.
- **`applyComplexFunction`** takes a function of an `m.Complex` (`[re, im]`) to an `m.Complex`, because JavaScript has no complex numbers. **`applyMatrix`** takes a 2 x 2 matrix, or uses the top-left 2 x 2 part of a 3 x 3 one.
- **`flip(axis)`** mirrors across the line in direction `axis`. In Manim, it is a half turn about `axis` in 3D; the picture is the same.
- **`shuffle`** uses a fixed seed: the same chapter gives the same order each time.
- **`wait({ frozenFrame })`** has no effect: the updaters run on every frame. `generateTarget(useDeepcopy)`, `getFamily(recurse)` and `matchPoints(mob, { copySubmobjects })` also take an argument that has no effect, as in Manim.

- **Updaters:** `getUpdaters` gives only the updaters that `addUpdater` added. A copy has no updaters.

- **Rate functions:** an animation calls a rate function with `t` only, as in Manim. `notQuiteThere` and `squishRateFunc` give a function of `t` only.
- **Complex numbers** are `[re, im]`, as points are: `ApplyComplexFunction((z) => …, mob)` and `ComplexHomotopy((z, t) => …, mob)` take and give `[re, im]`.
- **`Homotopy`** takes `(x, y, z, t) => [x, y]`, and `z` is 0. `applyFunctionKwargs` has `aboutPoint` and `aboutEdge`.
- **`ApplyMethod(mob.method, ...args)`** gives all the arguments to the method. Give the animation options with `setRunTime` and `setRateFunc`, or with `s.play`.
- **The engine runs most animations.** Their `createTarget`, `createStartingMobject`, `getOutline` and the other members give what Manim's give, but the engine does not call them. A subclass of `m.Animation` or `m.TransformAnimation` runs in JavaScript, and its members do the work, as in Manim.
- **`Add(a, b)`** adds the mobjects as one group. `AddTextWordByWord` shows the parts of the text (the submobjects) one after another.
- **The parameter `function`** of `ApplyFunction`, `ApplyPointwiseFunction`, `ApplyPointwiseFunctionToCenter`, `ApplyComplexFunction` and `PhaseFlow` is `func`: JavaScript reserves the word. It is the same positional argument.

## Names that are not in Manim

The API of `m`, of the mobjects and of the scene `s` is Manim CE's API. A chapter also uses the chapter format (`AulaChapter`, `paragraph`, `say`, `show`, `embed`, `pronounce`), which is not on `m` ([Chapters](./chapters.md#the-calls)). The names of this table are on `m`, on a mobject or on `s`, and are not in Manim CE on purpose. A test (`packages/aula-core/src/manim-ce.test.ts`) reads the names from the types of `m` and fails when a name is neither in Manim CE (`manim-ce.json`) nor in this table. A key is a name of `m` (`theme`), a member of every mobject (`Mobject.left`), a member of one class (`VDict.get`) or a member of the scene (`Scene.fadeAll`). A class that a Manim name makes (`CircleMobject`, which `m.Circle` returns) counts as that Manim name.

| aula names | Reason |
| --- | --- |
| `card`, `chapterCard`, `dockedHeading`, `NUMBER_GAP`, `theme`, `mergeTheme` | The presentation of every video: the chapter card, the docked heading, the default theme (of type `m.Theme`) and the rule that lays the parts of a theme (`m.ThemePart`) over each other ([Kits](./kits.md#themes)). |
| `Scene.fadeAll` | The usual end of a section: fades everything except the docked heading ([Differences from Manim CE](#differences-from-manim-ce)). |
| `Scene.warn`, `Scene.warnings` | The findings of a kit on the picture ([Kits](./kits.md#editorial-rules)). |
| `Mobject.left`, `Mobject.right`, `Mobject.top`, `Mobject.bottom`, `Mobject.bounds` | The edges as numbers. They give what `getLeft()[0]`, `getTop()[1]` and `getCorner` give, and stay ([Known issues](./known-issues.md), #1129). |
| `FRAME_WIDTH`, `FRAME_HEIGHT` | Manim's `config.frame_width` and `config.frame_height`. aula has no `config`. |
| `easeInSine`, `easeOutSine`, `easeInOutSine`, `easeInQuad`, `easeOutQuad`, `easeInOutQuad`, `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeInQuart`, `easeOutQuart`, `easeInOutQuart`, `easeInQuint`, `easeOutQuint`, `easeInOutQuint`, `easeInExpo`, `easeOutExpo`, `easeInOutExpo`, `easeInCirc`, `easeOutCirc`, `easeInOutCirc`, `easeInBack`, `easeOutBack`, `easeInOutBack`, `easeInElastic`, `easeOutElastic`, `easeInOutElastic`, `easeInBounce`, `easeOutBounce`, `easeInOutBounce` | Manim's `rate_functions.ease_in_sine` and the other ease functions, which `from manim import *` does not import. |
| `add`, `sub`, `mul`, `norm` | NumPy's `+`, `-`, `*` and `np.linalg.norm` on points: JavaScript has no operators on arrays. |
| `Image` | The picture of an image file or an SVG file ([Images](#images)). Manim's `ImageMobject` is out of scope. |
| `PlotMobject` | The class of what `plot` makes (Manim's `ParametricFunction` with `underlying_function`). |
| `Mobject.getPoints` | Manim's `points` attribute: the points are in the engine, so a method reads them. |
| `VDict.get`, `VDict.has` | Python's `vdict[key]` and `key in vdict`. `Graph` and `DiGraph` have `get` for `graph[vertex]`. |

## Out of scope

[`packages/aula-core/manim-ce.json`](../../packages/aula-core/manim-ce.json) lists every public class, function, constant and option of Manim CE, with its CE signature. `packages/aula-core/scripts/manim-ce.py` makes it from the CE source. A test (`packages/aula-core/src/manim-ce.test.ts`) fails when a CE name is not in `m` and not in this table. A key is a CE name in camelCase (`Arc`), a member (`Mobject.getImage`), an option (`Rotate(axis)`, `Mobject.rotate(axis)`) or a whole module (`manim.utils.file_ops`).

| CE names | Reason |
| --- | --- |
| `manim.mobject.three_d.three_dimensions`, `manim.mobject.three_d.polyhedra`, `manim.mobject.three_d.three_d_utils`, `ThreeDAxes`, `manim.scene.three_d_scene` | 3D. aula draws in 2D. |
| `IN`, `OUT`, `Z_AXIS`, `Mobject(dim)`, `Mobject.depth`, `Mobject.getZ`, `Mobject.setZ`, `Mobject.matchZ`, `Mobject.matchDepth`, `Mobject.scaleToFitDepth`, `Mobject.stretchToFitDepth`, `Mobject.getZenith`, `Mobject.getNadir`, `Mobject.become(matchDepth)`, `Mobject.rotate(axis)`, `Mobject.setZIndexByZPoint3D`, `Rotate(axis)`, `VMobject.setShadeIn3d` | 3D: a point has two numbers. |
| `manim.renderer.cairo`, `manim.scene.moving_camera_scene`, `manim.scene.zoomed_scene`, `Scene(cameraClass)`, `Scene.camera` | Cameras. A move does not move the frame. Only the camera mode of the chapter moves the content ([Camera modes](./chapters.md#camera-modes)). |
| `manim.mobject.types.image_mobject`, `RESAMPLING_ALGORITHMS`, `manim.utils.images`, `Mobject.getImage`, `Mobject.show`, `Mobject.saveImage`, `Scene.getImage`, `Scene.show`, `VMobject.colorUsingBackgroundImage`, `VMobject.getBackgroundImage`, `VMobject.matchBackgroundImage`, `VMobject(backgroundImage)` | Manim's image API. [`m.Image`](#images) is aula's picture object. |
| `manim.mobject.svg.svg_mobject` | SVG files as groups of shapes. [`m.Image`](#images) draws an SVG file as one picture. |
| `manim.mobject.opengl.dot_cloud`, `manim.mobject.opengl.opengl_point_cloud_mobject`, `manim.manager`, `RendererType` | The OpenGL renderer. aula records its own scene. |
| `manim.scene.vector_space_scene` | Scene classes. Each move gets the scene `s` of its item. Use `m.NumberPlane` and the animations in a move. |
| `Scene(renderer)`, `Scene(alwaysUpdateMobjects)`, `Scene(randomSeed)`, `Scene(skipAnimations)`, `Scene.renderer`, `Scene.render`, `Scene.setup`, `Scene.tearDown`, `Scene.construct`, `Scene.nextSection`, `manim.scene.section`, `manim.scene.scene_file_writer`, `manim.timeline` | The timeline and the narration clock. A chapter is a list of items, and the narration sets the time of each move. Refer to [Chapters](./chapters.md). |
| `Scene.addSubcaption`, `Scene.play(subcaption)`, `Scene.play(subcaptionDuration)`, `Scene.play(subcaptionOffset)`, `Scene.addSound`, `manim.utils.sounds` | The narration gives the sound and the subtitles. |
| `Scene.wait(stopCondition)`, `Scene.waitUntil` | The narration clock sets the end of a wait, not a condition. |
| `Scene.interactiveEmbed`, `Scene.interact`, `Scene.embed`, `Scene.checkInteractiveEmbedIsValid`, `Scene.onMouseMotion`, `Scene.onMouseScroll`, `Scene.onMouseDrag`, `Scene.onMousePress`, `Scene.onKeyPress`, `Scene.onKeyRelease`, `Scene.mouseScrollOrbitControls`, `Scene.mouseDragOrbitControls`, `Scene.setKeyFunction` | Interactive windows. aula records a video. |
| `manim._config`, `manim.utils.commands`, `manim.plugins`, `SCENE_NOT_FOUND_MESSAGE`, `CHOOSE_NUMBER_MESSAGE`, `INVALID_NUMBER_MESSAGE`, `NO_SCENE_MESSAGE`, `QUALITIES`, `DEFAULT_QUALITY`, `EPILOG`, `CONTEXT_SETTINGS`, `SHIFT_VALUE`, `CTRL_VALUE` | The Manim command, its settings and its plugins. aula has its own command, and one frame size and frame rate: use `m.FRAME_WIDTH` and `m.FRAME_HEIGHT`. |
| `manim.utils.file_ops`, `manim.utils.config_ops`, `manim.utils.iterables` | Python helpers for files, dictionaries and lists. Use the JavaScript ones. |
| `manim.utils.tex`, `manim.utils.tex_templates`, `manim.mobject.text.typst_mobject` | TeX templates and Typst. MathJax draws `MathTex` and `Tex`, with the packages that [Formulas](#formulas) lists. |
| `Mobject.animationOverrideFor`, `Mobject.addAnimationOverride`, `overrideAnimate`, `Mobject.setDefault`, `Mobject.initColors`, `Mobject.generatePoints` | Hooks for subclasses and defaults for a whole class. A chapter does not subclass a Mobject: give the options, or write a function that makes the mobject or the animation. |
| `Mobject.poseAtAngle`, `Mobject.rotateAboutOrigin(axis)` | 3D: a point has two numbers. |
| `Mobject.applyFunction(function)`, `Mobject.applyFunctionToPosition(function)`, `Mobject.applyFunctionToSubmobjectPositions(function)`, `Mobject.applyComplexFunction(function)` | `function` is a reserved word in JavaScript. The parameter is `func`, and a call gives it by its position. |
| `Scene.updateMeshes` | The meshes of the OpenGL renderer. aula records its own scene. |
| `VMobject(backgroundStrokeColor)`, `VMobject(backgroundStrokeOpacity)`, `VMobject(backgroundStrokeWidth)`, `VMobject.setBackgroundStroke`, `VMobject.setStroke(background)`, `VMobject.setStyle(backgroundStrokeColor)`, `VMobject.setStyle(backgroundStrokeWidth)`, `VMobject.setStyle(backgroundStrokeOpacity)`, `VMobject.getStrokeRgbas(background)`, `VMobject.getStrokeColor(background)`, `VMobject.getStrokeWidth(background)`, `VMobject.getStrokeOpacity(background)`, `VMobject.getStrokeColors(background)`, `VMobject.getStrokeOpacities(background)` | Background strokes. aula draws one stroke on each path: put a copy with a wider stroke behind it. |
| `VMobject(sheenFactor)`, `VMobject(sheenDirection)`, `VMobject.setStyle(sheenFactor)`, `VMobject.setStyle(sheenDirection)`, `VMobject.setSheen`, `VMobject.setSheenDirection`, `VMobject.rotateSheenDirection`, `VMobject.getSheenFactor`, `VMobject.getSheenDirection`, `VMobject.getGradientStartAndEndPoints` | Sheen gradients. A path has one fill colour and one stroke colour. |
| `VMobject.setStyle(backgroundImage)` | Manim's image API. [`m.Image`](#images) is aula's picture object. |
| `VMobject.rotate(axis)`, `VMobject(shadeIn3d)` | 3D: a point has two numbers. |
| `VMobject.initColors`, `VMobject.applyFunction(function)` | As `Mobject.initColors` and `Mobject.applyFunction(function)` above. |
| `VMobject.alignPoints(vmobject)`, `VMobject.pointwiseBecomePartial(vmobject)` | `Mobject` and `VMobject` are one class in aula: the parameter has the name of Manim's `Mobject` method, `mobject`. |
| `Scene.addMobjectsFromAnimations`, `Scene.compileAnimations`, `Scene.compileAnimationData`, `Scene.beginAnimations`, `Scene.isCurrentAnimationFrozenFrame`, `Scene.getMovingMobjects`, `Scene.getMovingAndStaticMobjects`, `Scene.updateToTime`, `Scene.validateRunTime`, `Scene.getRunTime`, `Scene.restructureMobjects`, `Scene.getRestructuredMobjectList` | The steps inside `s.play`, `s.add` and `s.remove`. The engine does them on the narration clock: call `s.play`, `s.add` or `s.remove`. |
| `Text(font)`, `Text(t2f)`, `Text(warnMissingFont)`, `Text.fontList`, `MarkupText(font)`, `MarkupText(warnMissingFont)`, `MarkupText.fontList`, `registerFont` | Fonts. Text uses the house font, Nunito Sans, or the video's fonts ([Fonts](#fonts)), not the fonts of the system. |
| `Text(disableLigatures)`, `MarkupText(disableLigatures)` | aula shapes text with no ligatures. |
| `Text(shouldCenter)`, `MarkupText(shouldCenter)`, `SingleStringMathTex(shouldCenter)`, `Text(useSvgCache)` | The SVG file that Pango or LaTeX makes. aula has no SVG step: the text is centred. |
| `Text.initColors`, `SingleStringMathTex.initColors` | A step of Manim's constructor. The colours are set when the mobject is made. |
| `MarkupText(justify)` | aula does not stretch the spaces of a line. Use `Paragraph` with an `alignment`. |
| `MathTex(texEnvironment)`, `Tex(texEnvironment)`, `SingleStringMathTex(texEnvironment)`, `SingleStringMathTex(texTemplate)`, `BulletedList(texEnvironment)` | MathJax typesets each part alone, with no LaTeX environment or template. For lines, put `\begin{aligned}` in one part. |
| `Code(codeFile)` | Files. Read the file in the chapter, and give `codeString`. |
| `Code.getPygmentsStyle`, `Code.getStylesList` | Pygments styles. `formatterStyle` is one of bat's two themes, `"dark"` or `"light"`. |
| `DecimalNumber(mobClass)`, `DecimalNumber(digitBuffPerFontUnit)`, `DecimalNumber(unitBuffPerFontUnit)` | Numbers are house-font text, not `MathTex`, and the font sets the spaces. |
| `DecimalNumber(showEllipsis)`, `DecimalNumber(includeBackgroundRectangle)` | `setValue` draws the glyphs again. Put a `Text("…")` or a `BackgroundRectangle` next to the number. |
| `Brace(backgroundStrokeWidth)`, `Brace(backgroundStrokeColor)` | aula has no background stroke. |
| `Variable(var)` | `var` is a keyword of JavaScript. The first argument is the value, as in Manim. |
| `Rotating(axis)`, `Transform(pathArcAxis)` | 3D: a rotation in 2D has no axis. |
| `Wait(stopCondition)` | The narration clock sets the end of a wait, not a condition. |
| `Animation.copy` | An animation plays one time: make a new one for each play. |
| `Animation.setDefault` | Global defaults. One engine runs all the chapters of a video (in the web app, all the videos), so a default that one chapter changes would change the others. Give the options in each call. |
| `overrideAnimation`, `Animation(useOverride)` | A decorator on a Mobject class. Node runs chapters with type stripping, which has no decorators. Call the animation that you want. |
| `Succession.updateActiveAnimation`, `Succession.nextAnimation` | Steps of the loop of a Succession, which the engine plays. `buildAnimationsWithTimings` gives the timings. |
| `ChangeSpeed.addUpdater(index)` | Updaters run in the order that they were added: `addUpdater` has no index. |
| `TipableVMobject(normalVector)`, `Arrow.getNormalVector`, `Arrow.resetNormalVector` | 3D: the normal of the plane of a tip. aula draws in one plane. |
| `Arc.generatePoints`, `Arc.initPoints`, `AnnularSector.generatePoints`, `AnnularSector.initPoints`, `Annulus.generatePoints`, `Annulus.initPoints`, `Line.generatePoints`, `Line.initPoints`, `ParametricFunction.generatePoints`, `ParametricFunction.initPoints`, `ImplicitFunction.generatePoints`, `ImplicitFunction.initPoints` | Hooks that Manim calls while it makes a mobject of a subclass. The shape functions of `m` make the points. To change them, use `setPoints`, or `setPointsByEnds` and `setPathArc` of a line. |
| `Annulus(markPathsClosed)`, `Rectangle(markPathsClosed)`, `Rectangle(closeNewPoints)` | Flags of Manim's renderer. The paths of these shapes are always closed. |
| `ParametricFunction(useVectorized)` | NumPy: Manim calls the function one time with an array of `t`. aula calls the function for each `t`. |
| `quaternionMult`, `quaternionFromAngleAxis`, `angleAxisFromQuaternion`, `quaternionConjugate`, `rotationMatrix`, `rotationMatrixTranspose`, `rotationMatrixZxz`, `zToVector`, `getUnitNormal`, `cartesianToSpherical`, `sphericalToCartesian`, `getShadedRgb`, `rotateVector(axis)`, `pathAlongArc(axis)`, `perpendicularBisector(normVector)` | 3D: rotations about an axis, normals, spherical coordinates and 3D shading. For a 2D rotation matrix, use `m.rotationAboutZ`. |
| `earclipTriangulation` | The triangles of a fill, for the OpenGL renderer. The renderer of aula fills paths. |
| `ManimColorDType` | The NumPy type of a colour. aula has no NumPy. |
| `ManimColor.gradient` | Manim CE raises `NotImplementedError`. Use `m.colorGradient`. |
| `binarySearch(function)` | `function` is a JavaScript keyword. The first parameter of `m.binarySearch` is `f`. |
| `CoordinateSystem(dimension)`, `CoordinateSystem.getZAxis`, `CoordinateSystem.plotSurface`, `Axes.plotLineGraph(zValues)`, `NumberLine.rotateAboutZero(axis)`, `NumberLine.rotateAboutNumber(axis)`, `ArrowVectorField(zRange)`, `ArrowVectorField(threeDimensions)`, `StreamLines(zRange)`, `StreamLines(threeDimensions)` | 3D: a z axis, a surface, or a rotation about an axis that is not the z axis. |
| `VectorField.getColoredBackgroundImage` | Manim's image API. [`m.Image`](#images) is aula's picture object. |
| `StreamLines.startAnimation(lineAnimationClass)` | The flow of the stream lines is always a passing flash of `timeWidth`. aula animations are not classes that the flow can interpolate. |
