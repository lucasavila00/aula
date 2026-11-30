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

`mob.animate`, `mob.width`, `mob.height` and `mob.submobjects` work as in Manim. `addUpdater`, `ValueTracker` and `alwaysRedraw` work as in Manim.

`mob.animate` chains the methods of a mobject that return the mobject. They change a copy, and the animation morphs `mob` into the copy:

- Position: `shift`, `moveTo`, `nextTo`, `toEdge`, `toCorner`, `alignTo`, `rotate`, `putStartAndEndOn`, `arrange`, `arrangeInGrid`.
- Size: `scale`, `stretch`, `scaleToFitWidth`, `scaleToFitHeight`, `stretchToFitWidth`, `stretchToFitHeight`, `fitWidth`, `replace`.
- Style: `setColor`, `setFill`, `setStroke`, `setOpacity`, `fade`.
- Shape: `become`, `becomePointsOf`, `applyFunction`.

There is no `setWidth` or `setHeight`: set `mob.width = 3` (Manim's setter, `scaleToFitWidth`), or use `scaleToFitWidth` or `stretchToFitWidth`, and the same for the height. A method that returns a value, such as `getCenter()`, is not in the type of the builder. `tsc` finds a method that the builder does not have. At run time, a method that the mobject does not have is an error: `… is not a function`.

`mob.animate({ rateFunc, lagRatio, pathArc, runTime })` sets the options of the animation, then chains the methods. The rate function is `smooth` by default. Refer to [Run times](#run-times). `tracker.animate` has only `setValue(value)` and `incrementValue(delta)`.

```ts
const dot = m.Dot([0, 0]);
const move = dot.animate.shift(m.RIGHT).setColor(m.YELLOW);
const slide = dot.animate({ rateFunc: m.linear }).shift(m.UP);
const level = m.ValueTracker(0);
const bar = m.alwaysRedraw(() => m.Rectangle({ width: 0.4, height: 0.1 + level.getValue() }));
const grow = level.animate.setValue(2);
```

`m.settle(...animations)` plays animations to their end at once, off stage. Use it to set up a state with the same code as a move. It is not in Manim.

```ts
const box = m.Square({ sideLength: 1 });
m.settle(box.animate.moveTo([2, 0]));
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

Every animation takes `rateFunc`, `lagRatio`, `remover` and `runTime`. `lagRatio` staggers the parts of the mobject. In a fade, a transform and `.animate`, the default 0 moves all the parts together. Refer to [Run times](#run-times) for `runTime`.

| Call | Options |
| --- | --- |
| `m.FadeIn(...mobs, opts)` | One or more mobjects. Several mobjects fade in as one group. `shift`: a vector. The mobject starts at its place minus `shift`, and moves to its place. `scale`: the size at the start, as a factor. The rate function is `smooth` by default. |
| `m.FadeOut(...mobs, opts)` | One or more mobjects. Several mobjects fade out as one group. `shift`: a vector. The mobject moves by `shift` while it fades. `scale`: the size at the end, as a factor. `targetPosition`: a point. The mobject moves its center to the point while it fades. At the end, the mobject is off the stage. |
| `m.LaggedStart(...animations, opts)` | `lagRatio`: each animation starts when the one before it is this fraction done. The default is 0.05, as in Manim. `rateFunc`: the rate of the whole group. The default is `linear`. |
| `m.AnimationGroup(...animations, opts)` | As `LaggedStart`, with `lagRatio` 0 by default: all together. |

```ts
const enter = m.FadeIn(label, { shift: m.UP, scale: 0.5 });
const both = m.FadeIn(circle, square, { shift: m.UP });
const leave = m.FadeOut(coin, { targetPosition: [3, -2] });
const cascade = m.LaggedStart(...bars.map((b) => m.GrowFromEdge(b, m.DOWN)), { lagRatio: 0.2 });
```

## Emphasis

The options and defaults are Manim CE's. The default colour is `m.YELLOW`, which is Manim's `PURE_YELLOW`.

| Call | Options |
| --- | --- |
| `m.Indicate(mob, opts)` | `scaleFactor` (1.2) and `color`: the mobject grows by `scaleFactor` and takes `color`, then goes back. The rate function is `thereAndBack`. |
| `m.Flash(pointOrMob, opts)` | A point, or a mobject (its center). `numLines` (12) lines go out from the center. Each line starts at `flashRadius` (0.1) and is `lineLength` (0.2) long. `lineStrokeWidth` (3), `color`, `timeWidth` (1): the length of the flash that passes along each line, as a fraction of the line. |
| `m.Circumscribe(mob, shape, opts)` | `shape` is `m.Rectangle` (the default) or `m.Circle`. It can also be the `shape` option. By default, a flash of `timeWidth` (0.3) passes around the shape. `fadeIn: true` fades the shape in, else it is drawn. `fadeOut: true` fades the shape out, else it is undrawn. Each takes half the run time. `buff` (`m.SMALL_BUFF`), `color`, `strokeWidth` (4). |
| `m.Wiggle(mob, opts)` | The mobject grows a little and rocks, then settles back. |

```ts
const look = m.Indicate(total, { scaleFactor: 1.5 });
const burst = m.Flash(coin, { flashRadius: 0.3 });
const ring = m.Circumscribe(label, m.Circle, { fadeOut: true });
```

`s.fadeAll({ keep })` fades out each object on the stage, except the docked heading and the objects in `keep` (a mobject or an array of mobjects). The fade takes 0.5 seconds and advances the clock by 0.5 seconds. When no object leaves, it takes no time. `keep` is its only option.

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
| Shapes | `AnnularSector`, `Arc`, `Arrow`, `BackgroundRectangle`, `Brace`, `Circle`, `CubicBezier`, `DashedLine`, `DashedVMobject`, `Dot`, `DoubleArrow`, `Ellipse`, `Line`, `Polygon`, `Rectangle`, `RegularPolygon`, `RoundedRectangle`, `Square`, `Star`, `SurroundingRectangle`, `Triangle`, `Vector` |
| Text and groups | `Code`, `MathTex`, `Tex`, `Text`, `VGroup`, `alwaysRedraw` |
| Animations | `AnimationGroup`, `Circumscribe`, `Create`, `DrawBorderThenFill`, `FadeIn`, `FadeOut`, `FadeTransform`, `Flash`, `GrowArrow`, `GrowFromCenter`, `GrowFromEdge`, `GrowFromPoint`, `Indicate`, `LaggedStart`, `MoveAlongPath`, `ReplacementTransform`, `Rotate`, `Succession`, `Transform`, `TransformMatchingTex`, `Uncreate`, `UpdateFromAlphaFunc`, `Wait`, `Wiggle`, `Write` |
| Classes | `Mobject`, `Animation`, `ValueTracker` |
| Directions | `ORIGIN`, `UP`, `DOWN`, `LEFT`, `RIGHT`, `UL`, `UR`, `DL`, `DR` |
| Constants | `FRAME_WIDTH`, `FRAME_HEIGHT`, `PI`, `TAU`, `DEGREES`, `SMALL_BUFF`, `MED_SMALL_BUFF`, `MED_LARGE_BUFF`, `LARGE_BUFF`, `BOLD`, `NORMAL` |
| Colours | `WHITE`, `BLACK`, `YELLOW` |
| Rate functions | `linear`, `smooth`, `rushInto`, `rushFrom`, `slowInto`, `doubleSmooth`, `thereAndBack` |
| Vector helpers | `add`, `sub`, `mul`, `norm`, `lerp` |
| Not in Manim | `Polyline`, `settle` |

Each name has a doc comment, which your editor shows. A name that `m` does not have is an error: `tsc` and `oxlint` find it.

## Differences from Manim CE

- **Narration:** `defineChapter`, `paragraph`, `say` and `show` are new. `say` and `show` are tagged templates: ``say`text` ``, ``show`note`((s) => { … })``. There is no `construct` method: each move is a function of `s`, the scene (`m.Scene`), as `self` in Manim. The narration clock sets the time of each `s.play`. Refer to [Chapters](./chapters.md).
- **`s.fadeAll({ keep })`** fades out everything except the docked heading and `keep`, in 0.5 seconds. It has no other option. Manim's `clear` removes it with no animation.
- **Points** have two dimensions.
- **Colours** are `"#RRGGBB"` strings. The engine has only `m.WHITE`, `m.BLACK` and `m.YELLOW`. `m.YELLOW` is Manim's `PURE_YELLOW` (`#FFFF00`), not Manim's `YELLOW`. The palette of your kit gives the other colours.
- **The default shape style** is a white stroke of width 4 and no fill, for every shape. In Manim, `Circle` is red. Give `color` for another colour.
- **`Rectangle`'s colour** is the `color` option. In Manim, `color` is also its first positional argument.
- **Text** uses the house font, Nunito Sans. `Code` uses JetBrains Mono. It has no `code_file` (read the file in the chapter), and `formatterStyle` has two of bat's themes, not the Pygments styles. `MathTex` and `Tex` use MathJax and its TeX font. They have no `tex_template` and no `tex_environment`, and `\color` is not available: colour the parts with `setColorByTex`. For lines, put `\begin{aligned} … \end{aligned}` in one part.
- **The chrome** (the title card, the chapter cards and the docked heading) is drawn by the engine with the `theme` of the workspace. Refer to [Kits](./kits.md#themes).
- **Names with no Manim equivalent:** `left()`, `right()`, `top()` and `bottom()` (numbers), `bounds()`, `fitWidth`, `becomePointsOf`, the `numDashes` option of `DashedLine` (the number of dashes, in place of `dashLength`), and the names in the "Not in Manim" row.
- **An animation plays one time.** Make a new animation for each `s.play`.

## What `m` does not have

`m` has only the Manim classes and options that aula can draw. For example, there are no 3D objects and no images.
