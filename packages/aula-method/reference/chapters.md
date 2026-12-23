# Chapters

A chapter is one module: the script, the storyboard notes and the animations, as items in time order. The hover docs of `@beff/aula` give each call.

## The chapter module

```ts
import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

const tile = (center: m.Point) => m.Square({ sideLength: 1 }).setFill(m.YELLOW, { opacity: 0.5 }).moveTo(center);

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled with unit squares.",
  camera: "push-in",
  timeline: () => {
    const first = tile([-0.5, 0.5]);
    const area = m.Text("area 1", { fontSize: 36 }).moveTo([0, -1.6]);
    return [
      paragraph(),
      say`A square with sides of one unit has an area of one.`,
      show`a yellow unit square fades in, with its area under it``25%`((s) => {
        s.play(m.FadeIn(first), m.FadeIn(area));
      }),
    ];
  },
});
```

- `timeline` makes the objects and returns the items. aula calls it again for each pass. Each call must return the same items: use no `Date` or `Math.random`.
- Make every object in `timeline`, not at the module top: the engine frees the objects of a pass when it ends.
- An object that a move makes and a later move uses: `let x: T;` before `return [`.
- aula draws the cards and the docked heading (`m.card`). Keep the picture below the heading.

## The calls

| Item                                | Rule                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `paragraph(notes?, { lead }?)`      | One narration cue, one visual idea, one `show` or more.                                                                  |
| ``say`text` ``                      | The next words. The only `${…}` is `pronounce(...)` ([Narration](./narration.md#a-reading-that-depends-on-the-context)). |
| ```show`note``25%`((s) => { … })``` | A move under the `say` above it. A `say` has a maximum of one `show`.                                                    |
| ``` show`note``25%` ```             | An open move: no animation yet. It runs as a hold.                                                                       |
| ```show`note``25%`(() => {})```     | A hold.                                                                                                                  |
| ``embed`note`(file)``               | A clip between two `say` items. Refer to [Clips between says](#clips-between-says).                                      |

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

## Camera modes

Each chapter must give `camera`: there is no default. The camera moves the content (not the chrome) slowly, on the time since the chapter start. A move cannot read or change it.

| Mode        | Motion                            | Use it for                                                                 |
| ----------- | --------------------------------- | -------------------------------------------------------------------------- |
| `"push-in"` | Scale 1 → 1.04 → 1 in 48 s.       | One picture in the centre, with room at the edges. The usual choice.       |
| `"drift"`   | ±0.11 units side to side in 64 s. | A wide picture, low or high in the frame, or one that reads left to right. |
| `"breathe"` | Scale 1 → 1.02 → 1 in 32 s.       | A picture that fills more of the frame.                                    |
| `"off"`     | None.                             | Code, a table, or a chapter with its own continuous motion.                |

Mix the modes across chapters.

### Safe area

Keep the content in the safe area: x from −6.83 to 6.83, y from −3.84 to 3.84, and clear of the docked heading (top left, above about y 3.3) by 0.15 units. No camera mode can then move it out of the frame. The frame is about 14.2 × 8 units, origin at the centre.

- `aula check` warns on content outside it (`layout-frame`).
- The notice band at the bottom of the frame is always reserved, with or without a [notice](./kits.md#the-notice): the safe area ends at y −3.45 (`notice-overlap`). `toEdge(m.DOWN)` and `toCorner` stop above it.
- `aula preview` draws the safe area (blue) and the caption band (amber).

### Caption band

The bottom quarter of the frame (y from −4 to −2) holds the captions. Keep every text, number and the object of a move above y −2. Only shapes that need no reading can be in the band (`caption-overlap`). `toEdge` and `toCorner` do not avoid it.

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

## Updaters in a move

A move runs one time, and aula scales its parts after it ends. An updater has one of two clocks:

- **The clock of the move:** an updater with no `dt` (`alwaysRedraw`, `always`), or with `{ clock: "move" }`. Its `dt` is Manim seconds.
- **The real clock:** every other updater with `dt` (`alwaysShift`, `alwaysRotate`, `cycleAnimation`, your flow). It runs at the same speed in the move and in the hold after it.

Rules for an object with a real-clock updater:

- After the first part of a move, the move cannot read, change or animate it. `FadeOut` of it, or of its group, is an error.
- To stop or fade it: animate `ValueTracker`s that its updater reads, then `s.remove` it. Keep it out of `s.fadeAll` with `keep`.
- An object that only follows others (a line between two dots) needs an updater with no `dt`.

```ts
// A flow: a real-clock updater reads `rate`. A later move stops it:
s.play(rate.animate.setValue(0), opacity.animate.setValue(0));
s.remove(stream);
```

Mutate a fixed pool of objects in a real-clock updater. `become` there makes new layers on each frame.
