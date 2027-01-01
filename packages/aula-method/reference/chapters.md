# Chapters

A chapter is one module: the script, the storyboard notes and the animations, as items in time order. The hover docs of `@beff/aula` give each call.

## The chapter module

```ts
import { m, AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const tile = (center: m.Point) => m.Square({ sideLength: 1 }).setFill(m.YELLOW, { opacity: 0.5 }).moveTo(center);

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled with unit squares.",
  ambientMotion: "breathe",
  timeline: () => {
    const first = tile([-0.5, 0.5]);
    const area = m.Text("area 1", { fontSize: 36 }).moveTo([0, -1.6]);
    return [
      paragraph`a square with sides of one unit has an area of one.`({ sources: ["notes/squares/areas.md"] }),
      say`A square with sides of one unit has an area of one.`,
      show`a yellow unit square fades in, with its area under it``25%`((s) => {
        s.play(m.FadeIn(first), m.FadeIn(area));
      }),
    ];
  },
});
```

- `timeline` makes the objects and returns the items. aula calls it again for each pass. Each call must return the same items.
- [The runtime of a video](./runtime.md) gives what the code can use.
- Make every object in `timeline`, not at the module top: the engine frees the objects of a pass when it ends.
- An object that a move makes and a later move uses: `let x: T;` before `return [`.
- aula draws the card of the chapter (`m.card`): the heading, in silence, for [the time that a viewer needs to read it](./narration.md#the-cards). The card fades out before the first word of the first paragraph, and the stage is then empty. With [`speakHeadings`](./narration.md#the-cards), the narrator says the heading, and the card stays until the end of its words.
- An object is in world space or in screen space. The ambient motion moves world space. An object in screen space, such as a logo, stays at its place on the screen: `s.addFixedInFrameMobjects(logo)`. `s.fadeAll`, `s.clear` and the fade at the end of the chapter leave it.

## The intro

The intro is chapter 0: the title of the video, and then the hook. It is a module of the video, and `intro` of the video in `aula.json` names it:

```ts
import { m, AulaIntro, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

export default AulaIntro({
  metaphor: "a square that grows.",
  ambientMotion: "breathe",
  timeline: () => {
    const square = m.Square({ sideLength: 1 }).setFill(m.YELLOW, { opacity: 0.5 });
    return [
      paragraph`two times the side gives four times the area.`({ sources: ["notes/squares/areas.md"] }),
      say`This square gets a side that is two times longer, and its area is four times larger.`,
      show`a yellow square fades in, and then it grows``50%`((s) => {
        s.play(m.FadeIn(square));
        s.play(square.animate.scale(2));
      }),
    ];
  },
});
```

- It is a chapter with no `id` and no `heading`. Its card shows the `title` of `aula.json`, and its name is `intro`. No other chapter can have this `id`.
- The first word of the hook comes 1 second after the last word of the title. The card fades out before it.
- With no `intro`, chapter 0 is only the title, and chapter 1 comes directly after it. The method then gives the warning `no-intro` for a video with more than one chapter.
- [RULES.md](../RULES.md#scripts) (Scripts 9) says what a good hook is.

## The calls

| Item | Rule |
| --- | --- |
| `paragraph(notes?, { lead, paragraphPauseSeconds }?)` | One narration cue, one visual idea, one `show` or more. |
| ``say`text` `` | The next words. The only `${…}` is `pronounce(...)` ([Narration](./narration.md#a-reading-that-depends-on-the-context)). |
| ``` show`note``25%`((s) => { … }) ``` | A move under the `say` above it. A `say` has a maximum of one `show`. |
| ``` show`note``25%` ``` | An open move: no animation yet. In `aula timeline` and `aula preview` it is a hold. In `aula check`, `aula build` and `aula export` it is the error `show-open-move`. |
| ``` show`note``25%`(() => {}) ``` | A hold. |
| ``` embed`note`(file) ``` | A clip between two `say` items. Refer to [Clips between says](#clips-between-says). |

- Write each item tag on one line, with no `${…}` except `pronounce`. Then `grep -n 'say`'` prints the script.
- Write the texts (`say` and notes) first, then the move functions.
- `s` is Manim's `self` (`m.Scene`). A move is synchronous: `s.play(…)` with no `await`. A helper that plays takes `s: m.Scene`.

## Clips between says

```ts
import page from "./clips/page.mp4";
import bell from "./samples/bell.wav";
import bellPicture from "./samples/bell.png";

say`Here is the page that the viewer sees.`,
embed`a recording of the page`(page),
say`Now a bell.`,
embed`a bell rings over a picture of the bell`(bell, { image: bellPicture }),
```

- The file is an [import](./api.md#files). The hover of `embed` gives the formats.
- Put the `embed` below a `say` that ends a sentence. That `say` has no `show`. A `say` has a maximum of one `embed`.
- The narration stops for the clip and 0.25 s. No move runs during a clip.
- A clip with a picture takes the place of the world. The notice and each object in screen space, such as a logo, stay over it. A sound with no picture changes nothing on the screen.

## Ambient motion

Each chapter must give `ambientMotion`: there is no default. The ambient motion moves world space (not the objects in screen space) slowly, on the time since the chapter start.

| Value | Movement | Use it for |
| --- | --- | --- |
| `"breathe"` | Scale 1 → 1.02 → 1 in 48 s. | One picture in the centre. The usual choice. |
| `"drift"` | ±0.11 units side to side in 128 s. | A wide picture, low or high in the frame, or one that reads left to right. |
| `"off"` | None. | Code, a table, or a chapter with its own continuous motion. |

Choose it again for each chapter, from its picture.

### Safe area

Keep the content in the safe area: x from −6.97 to 6.97, y from −3.92 to 3.92. No ambient motion can then move it out of the frame. The frame is about 14.2 × 8 units, origin at the centre.

- `aula check` warns on content outside it (`layout-frame`). The warning gives the box of the object and the move that corrects it, in scene units: `a Dot (x -1.59 to -1.37, y 3.74 to 3.96); move it 0.04 down`. The warnings of the notice band and of the caption band give them too.
- The notice band at the bottom of the frame is always reserved, with or without a [notice](./kits.md#the-notice): the safe area ends at y −3.52 (`notice-overlap`). `toEdge(m.DOWN)` and `toCorner` stop above it.
- `aula preview` draws the safe area (blue) and the caption band (amber).

### Caption band

The bottom quarter of the frame (y from −4 to −2) holds the captions. Keep every text, number and the object of a move above y −2. Only shapes that need no reading can be in the band (`caption-overlap`). `toEdge` and `toCorner` do not avoid it.

## The camera

`s.camera` moves the camera to a part of the picture. It has the names of Manim's `MovingCameraScene`. A chapter starts with the full picture, and a camera move changes no object.

```ts
s.play(s.camera.autoZoom([valve], { margin: valve.height }).shift([0, -0.2 * valve.height])); // close to the valve; the shift puts it above the captions
s.play(s.camera.frame.animate.moveTo(pump)); // to the next part, at the same size
s.play(m.Restore(s.camera.frame)); // back to the full picture
```

| Call | What it does |
| --- | --- |
| `s.camera.autoZoom(parts, { margin, onlyMobjectsInFrame, animate })` | The camera goes to one object or a list, as close as shows all of them. `margin` (default 0) is added to their width, or to their height when that fills the screen. `onlyMobjectsInFrame: true` ignores a part that is fully outside the view. `animate: false` moves the camera at once. |
| `s.camera.frame` | The rectangle of world space that the screen shows. |
| `s.camera.frame.animate` | An animation of it: `moveTo`, `shift`, `scale`, `set({ width })` or `set({ height })`. |
| `s.camera.frame.addUpdater((frame) => frame.moveTo(car))` | The camera follows an object. `clearUpdaters()` stops it. |
| `m.Restore(s.camera.frame)` | The full picture. |

- **The camera is only set, never read.** `s.camera.frame.width` and `label.nextTo(s.camera.frame, m.UP)` are [type errors](./cli.md#the-types). `scale(0.5)` replaces `frame.width / 2`. An object that must stay at a place of the screen is in screen space: `s.addFixedInFrameMobjects(label)`.
- The camera stays where a move leaves it, in the next moves of the chapter too. `s.fadeAll` and `s.clear` do not move it. The next chapter starts with the full picture.
- The ambient motion continues during a camera move and after it.
- The frame keeps the shape of the screen: another shape, or a turn, is the error `camera-frame-shape`. An animation with a `pathArc` moves the frame but cannot also change its width.
- A camera move is as long as each other animation: it takes a share of its `say` ([How long a move takes](#how-long-a-move-takes)).

`aula check` reads what the camera shows at the end of each play:

| Check | With the camera close or far |
| --- | --- |
| `layout-tiny` | The size of the text on the screen, in each view. A close camera does not correct a text that is too small in the full picture. |
| `layout-frame`, `notice-overlap` | Only the texts that the edge of the view cuts, or that are in the notice band. A shape can go past the edge, and a text fully outside the view is no finding. Move the camera frame, or make it wider. |
| `caption-overlap` | The place of the text on the screen: the captions cover the bottom quarter of each view. |
| `layout-overlap`, `layout-arrow`, `layout-shape` | The same as in the full picture. |

A text has one finding for each view: it can be good in the full picture and cut in a close one.

### The zoomed camera

The zoomed camera shows a small part of the picture a second time, larger, and the full picture stays. It has the names of Manim's `ZoomedScene`. The viewer sees two rectangles:

| Object | What the viewer sees |
| --- | --- |
| `s.zoomedCamera.frame` | The small frame: a rectangle around the part. The default is a square of 0.45 units in the centre of the picture. |
| `s.zoomedDisplay` | The zoomed display: a rectangle that shows this part larger. The default is a square of 3 units in the top right corner. `s.zoomedDisplay.displayFrame` is its border. |

```ts
s.zoomedCamera.frame.replace(s.zoomedDisplay, { stretch: true }).scale(0.3).moveTo(valve); // 0.3 times the size of the zoomed display
s.activateZooming({ animate: true }); // show the two rectangles
s.play(s.zoomedCamera.frame.animate.moveTo(pump)); // the zoomed display now shows the pump
s.play(m.FadeOut(s.zoomedDisplay, s.zoomedCamera.frame)); // remove the two rectangles
```

| Call | What it does |
| --- | --- |
| `s.activateZooming({ animate })` | Shows the two rectangles, in front of the other objects. With `animate: true`, the small frame first goes from the edges of the screen to the part. Then the zoomed display comes out of it. |
| `s.zoomedCamera.autoZoom(parts, { margin, onlyMobjectsInFrame, animate })` | The small frame goes to one object or a list, as small as holds all of them. The options are those of `s.camera.autoZoom`. |
| `s.getZoomInAnimation({ runTime })`, `s.getZoomedDisplayPopOutAnimation({ runTime })` | These two animations, for your own `s.play`. |
| `s.getZoomFactor()` | The height of the small frame divided by the height of the zoomed display. |

- The two rectangles are ordinary objects: you can move, scale, colour and read them. For another zoomed display, call `stretchToFitWidth`, `stretchToFitHeight` and `toCorner` on it first, before the small frame gets its size from it.
- `replace(s.zoomedDisplay, { stretch: true })` gives the small frame the proportions of the zoomed display. With other proportions, the zoomed display stretches the part.
- The zoomed display shows the objects of the picture. The line of the small frame is one of them: it shows at the edge. An object in screen space is not.
- `s.camera` moves the two rectangles with the picture. They cannot be in screen space: in `s.addFixedInFrameMobjects` they are the error `zoomed-display-fixed`.
- `aula check` does not read the texts in the zoomed display. A text that is too small in the picture has the finding `layout-tiny`, also when the zoomed display makes it large enough. So the zoomed display is for a detail of a shape, not for a small text.
- `aula check` does not say when the zoomed display covers the part that it shows. Look at the stills.

### The light

The camera has a light. `s.camera.autoLight(parts)` lights the parts, and the rest of the picture gets darker. It is not in Manim.

```ts
show`the light comes on the valve``25%`((s) => {
  s.play(s.camera.autoLight([valve, valveLabel]));
}),
show`the light goes to the pump``25%`((s) => {
  s.play(s.camera.autoLight([pump]));
}),
show`the light goes back``20%`((s) => {
  s.play(m.Restore(s.camera.light));
}),
```

| You want | You write |
| --- | --- |
| The light on parts, or on the next parts | `s.play(s.camera.autoLight([valve, valveLabel]))`, or one object: `s.camera.autoLight(valve)`. It lights the real shape of the parts, a little larger, with a soft edge. |
| All of the picture lit again | `s.play(m.Restore(s.camera.light))` |
| The light on line 4 of an `m.Code` | `s.play(s.camera.autoLight(code.codeLines.submobjects.slice(3, 4)))` |
| The camera close and the part lit | `s.play(s.camera.autoZoom([valve]), s.camera.autoLight([valve]))` |
| The light for a moment | `s.play(s.camera.autoLight(valve), { rateFunc: m.thereAndBack })` |

- At the start of a chapter the light is off: all of the picture is lit. `m.Restore` goes back to that. No `saveState()` is needed.
- From one part to the next, the old light fades out while the new one fades in.
- The light stays on its parts when the parts move, and when the camera moves.
- A thing on the screen, the zoomed display, the notice and the captions do not change.
- The light stays until `m.Restore`. `s.fadeAll()` and the end of the chapter also end it.
- `autoLight` is a shortcut. For a light that it cannot make (a place in a photo, a weaker light, a light that slides), the types of `s.camera.light.set` have the area, the soft edge and the strength. You can only set them, never read them.

| Code | When | Fix |
| --- | --- | --- |
| `bad-argument` (error) | `autoLight([])`, or parts that have no size. | Give the parts to light. |
| `unlit-text` (warning) | The narrator says all the words of a text, in their order, and during the whole `say` less than half of it is in the light, or in the [focus](#the-focus). Capital letters and punctuation do not count. All of an `m.Code` is one text, so a word or a line of it gives no warning. | Give the text too (`autoLight([part, text])` or `autoFocus([part, text])`), or put `m.Restore(s.camera.light)` or `m.Restore(s.camera.focus)` before that `say`. |

### The focus

`s.camera.autoFocus(parts)` keeps the parts sharp, and the rest of the picture is blurred.

| You want | You write |
| --- | --- |
| The focus on parts, or on the next parts | `s.play(s.camera.autoFocus([valve]))` |
| All of the picture sharp again | `s.play(m.Restore(s.camera.focus))` |

- A blurred text cannot be read: put each text that the narrator says in the parts. `aula check` warns with [`unlit-text`](#the-light).
- The focus starts, moves and ends as [the light](#the-light), but slower and softer: a change of the focus takes 1.5 seconds when the play has no `runTime`, and follows `m.easeInOutSine` when the play has no `rateFunc`.
- The blur is 0.35 at the start of a chapter, from 0 (sharp) to 1. The shapes can still be recognized. For a stronger blur: `s.camera.focus.set({ blur: 1 })` before `autoFocus`.

### The active colour

The active colour means "the cause is here now". It needs no function: give it to each part in one play, in the order of the cause, and give each part its own colour back after.

```ts
const ACTIVE = m.YELLOW; // or the active colour of the kit
const chain = [key, lever, hammer];

show`the active colour goes from the key to the lever to the hammer``80%`((s) => {
  for (const part of chain) s.play(part.animate.setColor(ACTIVE));
}),
show`the key, the lever and the hammer get their own colour back``20%`((s) => {
  s.play(...chain.map((part) => part.animate.setColor(m.WHITE)));
}),
```

- The plays share the time of the move. To make the colour reach a part on its word, split the `say` at that word, and give each part its own `show`.
- When the cause also moves the part, put the movement in the same play: `lever.animate.setColor(ACTIVE).rotate(0.3)`.
- `setStroke` for a line, `setFill` for a fill, `setColor` for both. An `m.Image` does not change its colour: use the light.

## The end of a chapter

aula fades out the last picture of each chapter in the last 0.5 seconds of the silence after the last word. The fade is only for world space: the notice and each object in screen space, such as a logo, stay. You write nothing for it, and there is no option. The last chapter of the video keeps its picture.

The slides, the article and the stills of `aula preview` show the full picture before the fade. Only the last motion still of a chapter can be in the fade: this is correct.

## Timing on spoken words

The narration is the clock. You do not write times.

- A move starts on the first word of the `say` above it (or `lead` seconds before it).
- A chapter has no move before its first `say`.
- To start a move on a later word, split the `say` at that word.
- Write about one spoken line for each picture change.
- `check`, `preview` and `timeline` use the predicted clock ([Arguments](./cli.md#arguments)).

## How long a move takes

Each `show` must give its timing. There is no default.

- `` `N%` `` (0 < N ≤ 100): a share of its `say`. `25%` is a quick change and a hold. `100%` fills the `say`.
- `` `Ns` ``: fixed seconds. Use it only when a share does not fit.

Write the move as Manim code. The engine scales all its times by one factor to fit the timing:

- Each `s.play`, `s.wait` and `s.fadeAll` is one part. Its Manim length is the play's `runTime` (or its longest animation), the wait's seconds (default 1), or 1 for `fadeAll`.
- The parts share the move length in proportion to their Manim lengths. Each part takes at least 0.5 s.
- When the `say` is longer, the picture holds. When the move is longer, the narration waits for it.

`aula check` warns on the timing rules of the method: refer to [Editorial rules](./kits.md#editorial-rules) for each rule and its defaults.

### A move starts a little before its words

`paragraph(notes, { lead })` starts each move `lead` seconds early. The method's paragraph gives 0.1 s; the core gives 0. Only the start changes. A move never starts before the move or clip before it ends.

## Motion that repeats or follows

Most motion is an animation in `s.play`: it starts, it ends, and the move continues. This section is for the other cases.

| You want | You write |
| --- | --- |
| A thing moves again and again, with no end: a wheel turns, dots go along a pipe | A loop: `m.Loop(animation)` |
| A thing moves a known number of times and then stands still: a light pulses three times, a wheel makes two turns | Animations in `s.play`: `for (let i = 0; i < 3; i++) s.play(m.Indicate(light));`, or `s.play(m.Rotating(wheel, { angle: 2 * m.TAU }));` |
| A shape stays between or around objects that move: an arrow, a brace, an area | `m.alwaysRedraw(() => shape)` |
| An object stays next to another object: a label on a dot | `label.addUpdater((label) => label.nextTo(dot, m.UP))` |
| A drawing shows a number that changes: a curve, a bar | `m.ValueTracker`, and `m.alwaysRedraw` that reads it |
| A number counts | `m.ChangeDecimalToValue(number, 250)` |
| A movement that your code computes: wheels that turn only while the car moves, a ball that bounces | `m.UpdateFromAlphaFunc`, with a function of `alpha` |

There is no `dt`. A function that you give to aula gets the object, and never the time. Do not count the calls of a function to get the time: the number of calls in a second is not fixed.

### A loop

`m.Loop(animation)` makes a new object. It shows the object of the animation, and it plays the animation again and again while it is on the screen. It is not in `s.play`, so the move does not wait for it.

A loop is an object as each other object: add it, put it in a group, shift it, scale it, turn it, fade it, remove it. The motion continues during all of this.

```ts
// A car drives to the right. Its wheels turn all the time, also while it fades in.
const wheelShape = m.VGroup(m.Circle({ radius: 0.4 }), m.Line(m.ORIGIN, [0, 0.4]));
// `m.Rotating` is one full turn, counterclockwise, at a steady speed. `-m.TAU` is clockwise.
const turning = (x: number) =>
  m.Loop(m.Rotating(wheelShape.copy().shift([x, -0.6]), { angle: -m.TAU, runTime: 2 }));
const body = m.RoundedRectangle({ width: 3, height: 1, cornerRadius: 0.2 });
const car = m.VGroup(body, turning(-0.9), turning(0.9)).shift([-4.5, 0]);
s.play(m.FadeIn(car));
s.play(car.animate.shift([9, 0]));
```

```ts
// Dots go along a path, again and again. One round is `seconds` long.
// `startAt` puts each dot at another part of the round, so the dots are spread along the path.
const flowAlong = (path: m.Mobject, count: number, seconds: number): m.Mobject =>
  m.VGroup(
    ...Array.from({ length: count }, (_, index) => {
      const dot = m.Dot(path.getStart(), { radius: 0.07 });
      const alongThePath = m.MoveAlongPath(dot, path, { runTime: seconds, rateFunc: m.linear });
      return m.Loop(alongThePath, { startAt: index / count });
    }),
  );
```

```ts
// The pipe is empty, and then it fills: the dots fade in one after the other, each at its place.
s.play(m.LaggedStart(...flow.submobjects.map((dot) => m.FadeIn(dot)), { lagRatio: 0.5 }));
```

```ts
// A loop can be in a loop: a moon goes around a planet, and the two go around the sun.
const planet = m.Dot([-2.5, -1]);
const moon = m.Loop(m.Rotating(m.Dot([-2, -1]), { aboutPoint: planet.getCenter(), runTime: 1 }));
const orbit = m.Loop(m.Rotating(m.VGroup(planet, moon), { aboutPoint: sun.getCenter(), runTime: 8 }));
s.add(orbit);
```

A loop continues in each later `show`, until it leaves the screen:

```ts
timeline: () => {
  const pipe = m.Line([-4, 0], [4, 0]);
  const flow = flowAlong(pipe, 5, 2);
  const bank = m.Square().shift([5, 0]);
  return [
    paragraph(),
    say`Money flows in.`,
    show`a pipe, and dots that go along it``50%`((s) => {
      s.add(pipe);
      s.play(m.FadeIn(flow));
    }),
    say`The bank grows.`,
    show`the bank comes in; the dots continue``50%`((s) => {
      s.play(m.FadeIn(bank));
    }),
    say`Then the money stops.`,
    show`the dots fade out while they move``50%`((s) => {
      s.play(m.FadeOut(flow));
    }),
  ];
},
```

| Question | Answer |
| --- | --- |
| When does it play? | While it is on the screen: from `s.add` or the start of `m.FadeIn`, to `s.remove`, the end of `m.FadeOut`, `s.fadeAll()` or the end of the chapter. If it left and you add it again, it plays from its start again. |
| How long is one round? | The `runTime` of the animation, in real seconds. The timing of the `show` does not change it. |
| Around which point does it turn? | `m.Rotating` turns around the centre of its object. For a clock hand, give the end that stands still: `m.Rotating(hand, { angle: -m.TAU, aboutPoint: hand.getStart() })`. |
| Which speed has it in a round? | The `rateFunc` of the animation. Give `m.linear` for a steady motion: with the default of most animations, each round starts slowly and ends slowly. `m.Rotating` is linear by default. |
| Can it repeat several animations together? | Yes: `m.Loop(m.AnimationGroup(a, b))`, `m.LaggedStart`, `m.Succession`, or `m.Broadcast` for a wave that goes out from a point. The loop then shows the objects of all of them. |
| What does it show? | The object of the animation, as it is at the line of `m.Loop`. A later change of that object, or of the path, does not change the loop. Add the loop to the stage, not the object that you gave it. |
| Where is it, for `nextTo`, `arrange` or an arrow? | Its box is around all the places that its object goes to in one round: for a wheel the wheel, for a flow the whole pipe. The box moves with the loop, and not with the motion inside: an arrow can point at a wheel that turns, but not at one dot of a flow. |
| How do I keep it through `s.fadeAll`? | `s.fadeAll({ keep: [flow] })`. |

`startAt` is the only option: the part of the first round that is already done, from 0 to 1. With 0.25, the first round starts after a quarter of its time.

**A loop has no stop.** For a flow that must stop, fade it out: `s.play(m.FadeOut(flow))`. For a wheel that must stop, do not use a loop: `s.play(m.Rotating(wheel, { angle: 2 * m.TAU }))` makes two turns and stands still.

**To change what a loop shows** (a slower flow, fewer dots, another colour): make a new loop, and change one for the other.

```ts
const slowFlow = flowAlong(pipe, 3, 5);
s.play(m.FadeOut(flow), m.FadeIn(slowFlow));
```

**To draw an object first and then make it loop:** `s.replace` puts the loop in the place of the object.

```ts
s.play(m.Create(wheelShape));
s.replace(wheelShape, m.Loop(m.Rotating(wheelShape, { runTime: 4 })));
```

| You write | Error | Fix |
| --- | --- | --- |
| `m.Loop` of an animation that is a function (`m.UpdateFromAlphaFunc`, a subclass of `m.Animation`) | `loop-no-formula`: this animation has no formula, so it cannot repeat | Use an animation of `m` that has one, for example `m.Rotating`, `m.MoveAlongPath`, `m.Indicate` or `m.Transform`. |
| An animation or a change that makes another shape or colour of a loop: `m.Transform(loop, box)`, `m.ReplacementTransform(box, loop)`, `m.Create(loop)`, `m.Indicate(loop)`, `loop.setColor(…)`, also on a group that has a loop | `loop-shape`: a loop can move, scale, turn and fade, but its shape and its colours are those of its animation | For another colour, change the object before you give it to `m.Loop`. To change a loop for another object, use `s.play(m.FadeOut(loop), m.FadeIn(box))`. |
| `s.play(m.Loop(…))` | `TS2345: Argument of type 'Mobject' is not assignable …` | A loop is an object, not an animation: `s.add(loop)` or `s.play(m.FadeIn(loop))`. |
| `m.Loop(…)` in the function of `m.alwaysRedraw` or of an updater | `loop-in-function`: a loop that is made again on each step always shows its start | Make the loop one time, before the function. The function can move it: `loop.addUpdater((loop) => loop.nextTo(dot, m.UP))`. |
| `{ startAt: 1.5 }` | `Loop: startAt is 1.5, and it must be from 0 to 1` | `startAt` is a part of one round, not seconds: 0.25 starts a quarter of the round in. |

### A shape that follows other objects

`m.alwaysRedraw` makes the shape again on each step of each play. Its function reads the objects of that moment.

```ts
// An arrow stays between two boxes while they move.
const left = m.Square().shift([-3, 0]);
const right = m.Square().shift([3, 0]);
const arrow = m.alwaysRedraw(() => m.Arrow(left.getRight(), right.getLeft()));
s.add(left, right, arrow);
s.play(left.animate.shift(m.UP), right.animate.shift(m.DOWN));
```

```ts
// A label stays above a dot.
const label = m.Text("cash");
label.addUpdater((label) => label.nextTo(dot, m.UP));
s.add(label);
s.play(dot.animate.shift([3, 0]));
```

- It stays correct in each later play, until you remove it. To stop it: `s.remove(arrow)`, or `label.clearUpdaters()`.
- Use `m.alwaysRedraw` when the shape is made again (an arrow, a brace, a curve). Use `addUpdater` when the object stays the same and only its place changes.
- `always` and `fAlways` are Manim's other spellings of `addUpdater`. Do not use `m.UpdateFromFunc` or `m.MaintainPositionRelativeTo` to follow an object: they are animations, and they stop after their own `runTime`.
- The objects that the function of `m.alwaysRedraw` makes live for one step. Do not keep them.

### A drawing that shows a number that changes

```ts
// A curve changes with `k`. An animation changes `k`, and the function draws the curve again.
const k = m.ValueTracker(1);
const curve = m.alwaysRedraw(() => axes.plot((x) => Math.sin(k.getValue() * x), { xRange: [0, 6, 0.1] }));
s.add(curve);
s.play(k.animate.setValue(3));
```

When the start and the end are two shapes, `m.Transform(curve, endCurve)` is smaller in the scene ([The size of a scene](./api.md#the-size-of-a-scene)).

### A number that counts

```ts
const total = m.Integer(0);
s.add(total);
s.play(m.ChangeDecimalToValue(total, 250));
```

### A movement that your code computes

Write the picture as a function of `alpha`, which goes from 0 to 1 during the animation. Start from a copy on each call, so that the function does not add up its own changes.

```ts
// The wheels turn only while the car moves: the turn comes from the distance.
// `stillCar` is a group of the body and two wheels that are plain shapes, not loops.
const start = stillCar.copy();
const distance = 9;
const wheelRadius = 0.4;
s.play(
  m.UpdateFromAlphaFunc(stillCar, (car, alpha) => {
    car.become(start);
    for (const wheel of car.submobjects.slice(1)) wheel.rotate((-distance * alpha) / wheelRadius);
    car.shift([distance * alpha, 0]);
  }),
);
```

For a simulation (a ball that bounces), compute all the places first, in a plain `for` of the chapter code. Then the function of `alpha` reads the place from that list. A movement that is computed cannot be a loop (`loop-no-formula`).
