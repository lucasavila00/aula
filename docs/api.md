# API

A scene and a kit import one namespace object, `m`, from `@beff/lonim`: `import { m } from "@beff/lonim"`. Everything Manim is `m.<ManimName>`, like Vitest's `vi`. The types are on `m` too: `m.Mobject`, `m.Animation`, `m.Point`, `m.Color`, `m.Theme`.

## Calls

Classes keep their Manim names. Snake_case names become camelCase.

- Call classes without `new`.
- Positional arguments keep Manim's order.
- Keyword arguments go in one last object, with Manim's names in camelCase.
- An omitted argument has Manim's default.

<!-- snippet: packages/doc-examples/api.test.ts#calls -->
```ts
const circle = m.Circle({ radius: 1 }).setFill(m.YELLOW, { opacity: 0.5 });
const label = m.Text("cash", { fontSize: 24, color: m.WHITE }).nextTo(circle, m.UP, { buff: 0.1 });
const arrow = m.Arrow([-2, 0], [2, 0], { buff: 0 });
const group = m.VGroup(circle, label).toEdge(m.LEFT, { buff: m.MED_LARGE_BUFF });
const animations = [m.FadeIn(group, { shift: m.UP }), m.GrowArrow(arrow)];
```

## Points

A point has two numbers: `[x, y]`. JavaScript has no operators for arrays, so `m.add`, `m.sub`, `m.mul`, `m.norm` and `m.lerp` are functions.

<!-- snippet: packages/doc-examples/api.test.ts#points -->
```ts
const a: m.Point = [1, 2];
const b = m.add(a, m.mul(m.RIGHT, 3)); // [4, 2]
const middle = m.lerp(a, b, 0.5); // [2.5, 2]
const length = m.norm(m.sub(b, a)); // 3
```

## `animate`, updaters and trackers

`mob.animate`, `mob.width`, `mob.height` and `mob.submobjects` work as in Manim. `mob.animate({ rateFunc })` sets the options of the animation. `addUpdater`, `ValueTracker` and `alwaysRedraw` work as in Manim.

<!-- snippet: packages/doc-examples/api.test.ts#animate -->
```ts
const dot = m.Dot([0, 0]);
const move = dot.animate.shift(m.RIGHT).setColor(m.YELLOW);
const slide = dot.animate({ rateFunc: m.linear }).shift(m.UP);
const level = m.ValueTracker(0);
const bar = m.alwaysRedraw(() => m.Rectangle({ width: 0.4, height: 0.1 + level.getValue() }));
const grow = level.animate.setValue(2);
```

`m.settle(...animations)` plays animations to their end at once, off stage. Use it to set up a state with the same code as a move. It is not in Manim.

<!-- snippet: packages/doc-examples/api.test.ts#settle -->
```ts
const box = m.Square({ sideLength: 1 });
m.settle(box.animate.moveTo([2, 0]));
```

## What `m` has

| Kind | Names |
| --- | --- |
| Shapes | `AnnularSector`, `Arc`, `Arrow`, `BackgroundRectangle`, `Brace`, `Circle`, `CubicBezier`, `DashedLine`, `DashedVMobject`, `Dot`, `DoubleArrow`, `Ellipse`, `Line`, `Polygon`, `Rectangle`, `RegularPolygon`, `RoundedRectangle`, `Square`, `Star`, `SurroundingRectangle`, `Triangle`, `Vector` |
| Text and groups | `Text`, `VGroup`, `alwaysRedraw` |
| Animations | `AnimationGroup`, `Circumscribe`, `Create`, `DrawBorderThenFill`, `FadeIn`, `FadeOut`, `FadeTransform`, `Flash`, `GrowArrow`, `GrowFromCenter`, `GrowFromEdge`, `GrowFromPoint`, `Indicate`, `LaggedStart`, `MoveAlongPath`, `ReplacementTransform`, `Rotate`, `Succession`, `Transform`, `Uncreate`, `UpdateFromAlphaFunc`, `Wiggle`, `Write` |
| Classes | `Mobject`, `Animation`, `ValueTracker` |
| Directions | `ORIGIN`, `UP`, `DOWN`, `LEFT`, `RIGHT`, `UL`, `UR`, `DL`, `DR` |
| Constants | `FRAME_WIDTH`, `FRAME_HEIGHT`, `PI`, `TAU`, `DEGREES`, `SMALL_BUFF`, `MED_SMALL_BUFF`, `MED_LARGE_BUFF`, `LARGE_BUFF`, `BOLD`, `NORMAL` |
| Colours | `WHITE`, `BLACK`, `YELLOW` |
| Rate functions | `linear`, `smooth`, `rushInto`, `rushFrom`, `slowInto`, `doubleSmooth`, `thereAndBack` |
| Vector helpers | `add`, `sub`, `mul`, `norm`, `lerp` |
| Not in Manim | `Polyline`, `TippedLine`, `SmoothCurve`, `CurveThrough`, `settle` |
| Kit helpers | `options`, `component`, `fail`. Refer to [Kits](./kits.md). |

The source of the list is [`manim.ts`](../packages/lonim/src/manim.ts). Each name has a doc comment. A name that `m` does not have is an error: `tsc` and `oxlint` find it. At run time, the diagnostic names the near name (`did you mean m.Circle?`).

## Differences from Manim CE

- **Narration:** `defineScene`, `s.paragraph`, `s.say`, `s.show` and `s.todo` are new. The narration clock sets the time of each `s.play`. There is no `construct` method and no `self`. Refer to [Scenes](./scenes.md).
- **`s.fadeAll({ keep })`** fades the picture out. Manim's `clear` removes it with no animation.
- **Points** have two dimensions.
- **Colours** are `"#RRGGBB"` strings. The engine has only `m.WHITE`, `m.BLACK` and `m.YELLOW`. The palette of your kit gives the other colours.
- **Text** uses the house font, Nunito Sans. There is no `Tex` and no `MathTex`.
- **The chrome** (the title card, the chapter cards and the docked heading) is drawn by the engine with the `theme` of the workspace. Refer to [Kits](./kits.md#themes).
- **Lint marks:** `markNode`, `markExempt`, `markDimOk`, `markStrike` and `setCheck` tell `lonim lint` how to treat an object. `setRefit` lets a component follow a scale or a move. Refer to [Kits](./kits.md#domain-checks).
- **Names with no Manim equivalent:** `left()`, `right()`, `top()` and `bottom()` (numbers), `bounds()`, `fitWidth`, `takePath`, `becomePointsOf`, and the names in the "Not in Manim" row.
- **An animation plays one time.** Make a new animation for each `s.play` (`E-JS-ANIM-USED`).

## Lottie limits

The engine records each section as Lottie, and a native tool draws the Lottie frames. The Manim classes and options that the Lottie builder cannot draw are not exported: for example, there are no 3D objects, no images and no LaTeX. If `m` does not have a name, lonim cannot draw it.
