# Chapters

This page is for the agent that writes chapters. The production steps are in the [skills of `@beff/aula-method`](./kits.md#the-skills-of-the-method).

A chapter is one part of a video, in one module. It holds the spoken script, the storyboard notes and the animations, in items in time order.

## The chapter module

```ts
import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

/** A unit square at `center`. */
const tile = (center: m.Point) => m.Square({ sideLength: 1 }).setFill(m.YELLOW, { opacity: 0.5 }).moveTo(center);

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled with unit squares.",
  camera: "push-in",
  timeline: () => {
    const first = tile([-0.5, 0.5]);
    const more = [tile([0.5, 0.5]), tile([-0.5, -0.5]), tile([0.5, -0.5])];
    const area = m.Text("area 1", { fontSize: 36 }).moveTo([0, -1.6]);

    return [
      paragraph(),
      say`A square with sides of one unit has an area of one.`,
      show`a yellow unit square fades in, with its area under it``25%`((s) => {
        s.play(m.FadeIn(first), m.FadeIn(area));
      }),

      paragraph(),
      say`Now double the length of each side.`,
      show`three more unit squares grow beside it, into a square of side two``25%`((s) => {
        s.play(...more.map((t) => m.GrowFromCenter(t)));
      }),
      say`The new square holds four unit squares, so its area is four.`,
      show`the area under the square changes from one to four``25%`((s) => {
        s.play(m.Transform(area, m.Text("area 4", { fontSize: 36 }).moveTo([0, -1.6])));
      }),
    ];
  },
});
```

The module has imports, plain constants (source paths, numbers) and one `export default AulaChapter({ id, heading, metaphor, camera, timeline })`.

- A chapter imports `m`, `AulaChapter` and the items (`paragraph`, `say`, `show`) from `@beff/aula`. It also imports its kit and its own components as ordinary modules.
- `camera` is the camera mode of the chapter: how the camera moves the picture while the chapter plays. Each chapter chooses one. Refer to [Camera modes](#camera-modes).
- `timeline` makes the objects of the chapter and returns the items in time order.
- `timeline` uses no host API: no `Date`, no `Math.random`, no `console`. Each call must return the same items.
- One file is one chapter. The heading of the chapter is the `heading` of `AulaChapter`. The video module imports the default export and lists it in the `chapters` of `AulaVideo`, in order. Refer to [Getting started](./getting-started.md#make-a-first-video).

## How aula runs a chapter

1. aula calls `timeline` to read the chapter. Each call makes new objects and must return the same items.
2. To read the text (`timeline`, the text rules of `check`, the narration, the web app), aula uses the items and calls no move.
3. To check the picture (`check`), aula calls the moves in list order, with no clock: the order pass. Each animation jumps to its end, and the checks look at the picture after each play.
4. To draw (`preview`, `export`, the web app), aula calls `timeline` again and each move one time, as Manim's `construct()`, from the first word of its `say` (or a lead before it), on the narration clock. aula knows the parts of a move only when it ends, so it records each part at the longest length that the part can get, and then compresses it to its final length. Refer to [How long a move takes](#how-long-a-move-takes).

Each command calls `timeline` and the moves again: `check`, `preview`, `export` and the web app must draw the same picture. So keep the state of a chapter in `timeline`, and do not use `Math.random` or `Date` in it.

## The title card, the chapter cards and the docked heading

aula draws these for every video. A chapter does not draw them. The default card, `m.card`, draws them, and a video can replace it (refer to [Kits](./kits.md#replace-the-card)).

- The title card is chapter 0. It shows the title of the video while the narration speaks it.
- Each chapter starts with its chapter card: the `heading` of `AulaChapter` and the chapter number, such as `01 / 05`.
- After the card, the heading and the number dock at the top-left, and stay there while the chapter plays. Keep the picture below them.

The `picture` of the theme of the video gives their colours, sizes and fonts, and its `card` gives their layout and their motion. Refer to [Kits](./kits.md#themes).

## The calls

| Call | Description |
| --- | --- |
| `AulaChapter({ id, heading, metaphor, camera, timeline })` | The chapter heading, the metaphor (the one picture that the chapter is built on), the camera mode (`"push-in"`, `"drift"`, `"breathe"` or `"off"`, refer to [Camera modes](#camera-modes)), and `timeline`: a function with no parameters that makes the objects of the chapter and returns the items. The heading is a ``say`…` ``, as each text that the narrator speaks ([ADR 07](../adr/07-spoken-text-is-say.md)). A plain string is a type error, and an error at the line of the call with the fix: ``AulaChapter: write heading: say`…`, not a string``. A word that needs a reading gets `pronounce` in it ([Narration](./narration.md#a-reading-that-depends-on-the-context)). |
| `paragraph(notes?, check?, { lead }?)` | Starts a paragraph: one narration cue and one visual idea. `notes`, `check` and `lead` are for kits and frameworks. Refer to [Paragraphs](#paragraphs). |
| ``say`text` `` | The next words of the narration. The says of a paragraph are joined with one space. A `${…}` in it can only be `pronounce(written, reading)`: one word that the narrator reads differently. The captions show the written word. Refer to [Narration](./narration.md#a-reading-that-depends-on-the-context). |
| ``` show`note``25%`((s) => { … }) ``` | A move. The note says what changes on screen. The timing after it gives the length of the move. The function changes the picture. It is synchronous, as Manim's `construct`: `s.play(…)` with no `await` ([ADR 08](../adr/08-sync-moves.md)). The move belongs to the `say` above it. A `say` has a maximum of one `show`. Refer to [How long a move takes](#how-long-a-move-takes). |
| ``` show`note``3s`((s) => { … }) ``` | A move of 3 seconds. Use seconds only when a share of the `say` does not fit. |
| ``` show`note``25%` ``` | An open move: no animation yet. It runs as a hold. `aula check` counts the open moves. |
| ``` show`note``25%`(() => {}) ``` | A hold: the picture does not change. |
| ``` embed`note`(demo) ``` | A prepared clip, an [imported file](./api.md#files), that plays between two `say` items, while the narration is silent. The note says what the viewer sees and hears. Refer to [Clips between says](#clips-between-says). |

Each `show` has its timing, also an open move and a hold. ``show`note` `` with no timing is a type error, and aula stops at its line: `show: the move has no timing`.

`s` is the scene of a move, as `self` in a Manim `construct`. Its type is `m.Scene`. A helper that plays takes it as a parameter: `const tidy = (s: m.Scene, leaving: m.Mobject[]) => …`.

| Scene call | Description |
| --- | --- |
| `s.play(...animations, { runTime, rateFunc, lagRatio })` | Plays the animations together. In a move, a play is one part of the move, and its `runTime` (or the run time of its longest animation) is its Manim length. Refer to [Run times](./api.md#run-times). |
| `s.add(...mobjects)`, `s.remove(...mobjects)` | Puts objects on screen, or takes them off, with no animation. |
| `s.bringToFront(...mobjects)`, `s.bringToBack(...mobjects)` | Draws the objects over, or under, all the others, in their order. An object that is not on screen is added. `bringToFront` is the same as `add`, as in Manim. |
| `s.wait(seconds)` | Holds the picture for one part of the move. Its Manim length is `seconds`, or 1 with no seconds. |
| `s.fadeAll({ keep })` | Fades everything out, except the docked heading and the objects in `keep`. It is one part of the move, with a Manim length of 1. |
| `s.getTopLevelMobjects()` | The objects on screen, except the docked heading, that no other object on screen holds. `m.VGroup(...s.getTopLevelMobjects())` is everything on screen as one group. |
| `s.time` | The seconds since the chapter start. In a move, the clock of the move: the start of the move plus the Manim lengths of its parts so far. |
| `s.warn(code, message, at)` | A kit finding on the picture: a warning with a stable `code` and a message that says the fix. `aula check` prints it. Assert on `code` in tests, never on `message`. Refer to [Kits](./kits.md#editorial-rules). |

## Clips between says

An `embed` plays a file that you prepared (a screen recording, a sound) in the middle of a paragraph. The narration is silent while it plays. Import the file at the top of the chapter module, and write the `embed` below the `say` that comes before it:

```ts
import page from "./clips/page.mp4";
import bell from "./samples/bell.wav";
import bellPicture from "./samples/bell.png";

// In the timeline:
say`Here is the page that the viewer sees.`,
embed`a recording of the page`(page),
say`Now the second page.`,
embed`a bell rings over a picture of the bell`(bell, { image: bellPicture }),
```

| Call | Description |
| --- | --- |
| ``` embed`note`(demo) ``` | A video (MP4 with H.264 and AAC, or WebM with VP8 or VP9 and Opus or Vorbis). It fits the 16:9 picture, centred, on the background of the theme. Its own sound plays. |
| ``` embed`note`(sound, { image: picture }) ``` | A sound (WAV with PCM, or MP3) over a picture (PNG or JPEG). The picture is the only option, and it is only for a sound. |
| ``` embed`note`(sound) ``` | A sound with no picture. The picture that is on the screen stays. |

Rules:

- The file and `image` are imports ([Files](./api.md#files)): the path starts at the folder of the module that imports the file. The file is in the site of the video, so the clip travels with the video.
- An `embed` is below a `say` of its paragraph, and a `say` has a maximum of one `embed`. A `say` that has an `embed` has no `show`: its move would run while the clip plays. A clip does not play inside a move.
- The clip starts where the next `say` would start, or when the move above it ends, if that is later. The narration is silent for the length of the clip and 0.25 second, and then the next `say` starts. So nothing overlaps, and nothing moves while a clip plays. The `say` above it should end a sentence: `check` warns when it does not.
- The length of the clip is the length in the file header, rounded up to a frame (60 frames a second). Each command uses this number, so the video and the narration have the same length. A file with no length in its header is an error.
- A file has a maximum of 50 MB.
- `aula check` stops at the line of the import when the file is not there, at the line of the `embed` when it has a format or codec that aula does not play or is too big, and when it is not below a `say`.
- No settings: no gain, no offset, no sound under the narration, no sync to the words of a `say`.

`timeline` prints each `embed` with its file and length. `preview` shows the picture of a sound, or the held picture, and a card with the name and the length for a video. `aula web` plays the clip in the page, on the clock of the narration. `export` puts the video and the sound into the MP4 file with `ffmpeg`. Refer to [CLI](./cli.md#export).

## Camera modes

A picture that does not move for more than about 3 seconds looks dead. With a `25%` move, most of the time of a video is a hold, after the move. So the picture of each chapter moves a little, with a camera.

Each chapter chooses its **camera mode**, in the `camera` of `AulaChapter`. There is no default: `"off"` is a choice too, so no chapter gets a still picture by accident.

Each mode is a **slow pulse with a fixed period**. It starts at rest on the first frame of the chapter, and it repeats until the chapter ends. Each half of a period is one slow move of 16 seconds or more, at the speed of a documentary push-in: the viewer feels the picture live, but does not watch the camera.

Each mode moves the content, on average, at most 0.0115 units a second (1.5 px a second at 1080p): a pan moves every point, a zoom moves the edges most. This speed is at the lower threshold of motion, so the viewer does not see the picture slide. The table gives the speed of the camera; for `"drift"`, every point of the content moves at that speed.

| Mode | One period | Most | Period | Most speed (at 1080p) |
| --- | --- | --- | --- | --- |
| `"push-in"` | The content grows slowly from the centre of the frame, and goes back. | 4% larger (scale 1.00 → 1.04 → 1.00) | 48 seconds (24 in, 24 out) | 0.26% a second (2.5 px a second at the left and right edges) |
| `"drift"` | The content moves slowly to the right, back, to the left, and back. | 0.11 units to each side (about 1% of the width) | 64 seconds | 0.011 units a second (1.5 px a second, for every point) |
| `"breathe"` | A smaller push-in: the content grows and goes back. | 2% larger (scale 1.00 → 1.02 → 1.00) | 32 seconds (16 in, 16 out) | 0.2% a second (1.9 px a second at the left and right edges) |
| `"off"` | Nothing moves. The frames are the frames of a chapter with no camera. | — | — | — |

The rules of every mode:

- **A camera on the content.** The mode moves the content of the chapter: everything except the chrome. The chrome (the chapter card and the docked heading) does not move.
- **A function of the time.** The camera depends only on the time since the start of the chapter. The length of the chapter, the moves, the holds and the clips do not change it. A short chapter and a long chapter move at the same speed. The period is in real time at every speed of the player: at 2×, the content moves 2 times faster, and the camera keeps its pace ([The speed](./web.md#the-speed)).
- **No jumps.** A pulse is a raised cosine (rest, most, rest). `drift` goes from rest to its right side on a half cosine (22.6 seconds), and then sways from side to side on a cosine. Each mode starts with no speed, the speed changes smoothly, and the motion never stops suddenly. The next chapter starts at rest again: its card covers the cut.
- **Slow and calm.** The camera turns back at most once in 16 seconds, with no speed at the turn. The periods are 32 seconds or more: far from the 0.2 to 0.4 Hz where an oscillating zoom makes viewers sick. The camera does not stop for a move: it is about 100 times slower than a move, so the eye follows the move.
- **The mode does not change the checks.** The content stays in the [safe area](#safe-area), so no mode can move it out of the frame or onto the docked heading. `aula check` does not look at the camera.

A chapter with no `camera`, or a `camera` that is not a mode, is an error of `aula check` at the `AulaChapter` line: `AulaChapter: the chapter has no camera mode`. The message lists the modes.

To choose a mode:

- `"push-in"` for a chapter that builds one picture in the centre of the frame, with room at its edges. It is the usual choice.
- `"drift"` for a wide picture that is low or high in the frame, or a picture that reads from left to right: the content does not grow.
- `"breathe"` for a picture that fills more of the frame: it moves less than `"push-in"`.
- `"off"` for a picture that the viewer must read in detail (code, a table), or a chapter whose motion is its own (a flow that runs all the time).
- Mix the modes from chapter to chapter. A chapter can change its mode with no other change.

The camera is a part of the engine, not of a move: a move cannot read or change it. The values of each mode are in the `MODES` table of `crates/aula-engine/src/camera.rs`.

### Safe area

**Keep the content in the safe area, and what the viewer reads above the caption band.** This is the one rule of the layout for the camera.

| Zone | Where | What can be there |
| --- | --- | --- |
| Margin | Out of the safe area: less than 0.27 units from the left and right edges, 0.15 units from the top and bottom edges. | Nothing of the content (`layout-frame`, as today). |
| Docked heading | The top left corner, above about y 3.3. | The chrome only. The content stays clear of it by the margin (`layout-frame`, as today). |
| Content area | The safe area above the band: x from −6.83 to 6.83, y from −2 to 3.84, below the docked heading. | Everything. Each text, each number and the object that the note of a move is about must be here. |
| Caption band | y from −4 to −2 (the content: down to −3.84, or to −3.45 with a notice). | Shapes that the viewer does not need to read at that moment: the lower part of a large shape, a ground line, a track, an object that passes through or that waits for a later move. No text. |
| Notice band | y from −4 to −3.6, only in a video with a notice. | The notice only (`notice-overlap`, as today). |

The frame is `m.FRAME_WIDTH` by `m.FRAME_HEIGHT` units (about 14.2 by 8), with the origin at the centre. The safe area is the frame less a margin on each side, and less the docked heading with the same margin around it:

| | Margin on each side | Safe area |
| --- | --- | --- |
| Width | 0.27 units (1.9% of the width) | x from −6.83 to 6.83 |
| Height | 0.15 units (1.9% of the height) | y from −3.84 to 3.84 |

The engine computes the margin from the `MODES` table (`camera::safe_area`). It is the smallest margin for which no mode, at any frame, moves a point of the safe area out of the frame or onto the docked heading. Now `"push-in"` sets it: at 4% larger, a point at the edge of the safe area moves to the edge of the frame. A change to `MODES` changes the margin, and no other code.

- With the rules of [`@beff/aula-method`](./kits.md#editorial-rules) in the theme, `aula check` warns when a text or a shape of the content is out of the safe area, or nearer to the docked heading than the margin, after any move (`layout-frame`). The rule is the same for every chapter and every mode, `"off"` too. So a change of mode never changes the findings.
- A shape that is fully out of the frame is not seen, and is no finding. The chrome (the card and the docked heading) does not move: it needs only to be in the frame.
- A video with a [notice](./kits.md#the-notice) (`theme.picture.notice`) has a band 0.4 units high at the bottom edge of the frame, with the text of the notice. The safe area ends above the band, by the same margin: y from −3.45. `toEdge` and `toCorner` take the top of the band as the bottom edge of the frame, so `toEdge(m.DOWN)` and `toCorner(m.DL)` put the content above the notice. `aula check` warns when a text or a shape of the content is in the band or nearer to it than the margin (`notice-overlap`).
- `aula preview` draws the edge of the safe area on each still and motion still as a thin blue dashed line, and the top of the caption band as a thin amber dashed line. The docked heading and its margin are not drawn: keep the content about 0.15 units below the heading. `aula preview --no-guides` leaves the lines out, so each still is the frame as the player and the export show it.

### Caption band

The caption band is the bottom quarter of the frame: y from −4 to −2, on the full width. Captions show there. The web player draws them near the bottom of the picture, the players of the exported MP4 draw its subtitle track at the bottom, and the control bar of a player is at the bottom. A two-line caption takes 13% to 22% of the height of the frame, by its size and the size of the window.

**Keep each text, each number and the object that a move is about above the band.** The band can hold shapes that the viewer does not need to read at that moment.

- With the rules of [`@beff/aula-method`](./kits.md#editorial-rules) in the theme, `aula check` warns when a text of the content is in the band after any move (`caption-overlap`). A shape in the band is no finding.
- `aula preview` draws the top of the band on each still and motion still as an amber dashed line.
- The band is the same for every video. Captions are always at the bottom. `toEdge` and `toCorner` do not use the band.
- The notice band is in the caption band. The caption of the web player is above the notice: its bottom edge is 8% above the edge of the picture.

## State across moves

- Objects for the whole chapter: `const` before `return [`.
- An object that a move makes and a later move uses: `let name: Type;` before `return [`, and the move assigns it.
- A `const` inside a move is local to the move.
- The moves run in list order, so the state at a move is what the moves above it made.

aula calls `timeline` again for each run, so no state stays between runs.

## Paragraphs

A paragraph is one narration cue: its `say` texts joined with one space. The narration speaks the `say` texts as they are: aula does not read Markdown or LaTeX in them.

`paragraph()` takes no notes. A kit can give it notes (a record of strings and lists of strings, which `timeline` prints, and which the `paragraph` hook of a rule of the theme reads). The ``paragraph`mechanism`({ sources })`` of `@beff/aula-method` is such an item, and the rules of the method check its notes. Refer to [Kits](./kits.md#editorial-rules).

A kit or a framework can also give the paragraph a lead: `paragraph(notes, check, { lead: 0.1 })`. Each move of the paragraph then starts `lead` seconds before the first word of its `say`. Refer to [A move starts a little before its words](#a-move-starts-a-little-before-its-words).

## Timing on spoken words

The narration is the clock. You do not write times.

- A move starts on the first word of the `say` above it, or a lead before it when its paragraph has one. Refer to [A move starts a little before its words](#a-move-starts-a-little-before-its-words).
- Each `show` is below a `say` of its paragraph. A chapter has no move before its first `say`. The opening picture is the `show` below the first `say`.
- To start a move on a later word, split the `say` at that word. Do not use cue numbers or quoted phrases.
- A move takes the share of its `say`, or the seconds, that its timing gives. Refer to [How long a move takes](#how-long-a-move-takes).
- Each paragraph changes the picture: it has a minimum of one `show`.
- A chapter starts at once: the heading is spoken from the first frame, and the heading card fades in while the heading is spoken. The card is docked 1.0 second after the heading ends. The first word of the first paragraph comes 1.5 seconds after the heading ends, 0.5 second after the card is docked ([Pauses](./narration.md#pauses)). If the first word comes before the card is docked (a video's own `card` that docks later), the narration waits until the card is docked.
- `aula check`, `aula preview` and `aula timeline` time the moves on the predicted clock (aula-voice's duration predictor alone, with no sound): they run no other voice and do not read the narrator of the theme (#1384), so a series check is fast and the three commands give the same times. The cues go to the narrator while the order pass runs, and the moves run on the clock after it. Each clock adds the same pauses as the narration (refer to [Pauses](./narration.md#pauses)). No cue has a pause before it. `aula web` narrates and draws on the real word times. The narrator's clock (aula-voice) is the clock of its audio; the predicted clock is close to it, so a timing finding near a limit can move by the difference against `export` and the web app. Refer to [Narration](./narration.md#word-timings).

## How long a move takes

Each `show` gives its timing. There is no default: the length of a move is a pacing choice for each move, and a default would hide that choice.

A move starts on the first word of its `say`, or a little before it ([A move starts a little before its words](#a-move-starts-a-little-before-its-words)). Its timing, the second template after the note, gives its length. Choose one form:

- `` `25%` `` for a quick change and then a hold to the end of the `say`;
- `` `100%` `` for a motion that fills the `say`;
- `` `Ns` `` for a fixed length that does not change with the speed of the narration.

**A share of its `say`:** `` `N%` ``, with 0 < N ≤ 100. The length of a `say` is from its first word to the first word of the next `say`, or to the end of the speech of its paragraph. A share scales with the speed of the narration.

**Seconds:** `` `Ns` ``, with N > 0, as `` `3s` ``. It is exact: it does not change with the `say` or with the speed of the narration. Use it only when a share does not fit.

The timing is a number and its unit, with no space: `` `12.5%` `` and `` `0.8s` `` are correct. Other text, as `` `25` ``, `` `150%` `` or `` `fast` ``, is an error at the item: ``show: `fast` is not a timing``. A `show` with no timing is also an error: `show: the move has no timing`.

Write the function of a move as Manim code. The engine multiplies all its times by one factor, so that the move has the length that its timing states.

- **Parts.** Each `s.play`, each `s.wait` and each `s.fadeAll` of the move is one part. Each part has its Manim length, the time that it takes in Manim: for a play, its `runTime`, or the run time of its longest animation (1 second for most animations); for a wait, its seconds (`s.wait()` is 1 second); for a fade, 1 second.
- **The split.** The parts split the length of the move in proportion to their Manim lengths. A `runTime` or the seconds of a wait make a part longer or shorter than the other parts, and do not change the length of the move. When the Manim lengths of a `` `Ns` `` move add up to N, each `runTime` is exact seconds.
- **The floor.** Each part is a minimum of 0.5 seconds. A part that gets less takes 0.5 seconds, and the other parts share the rest of the length in proportion. When the parts at 0.5 seconds each are longer than the move, each part takes 0.5 seconds and the move is longer than its timing. For example, a move of 2 seconds with Manim lengths 0.2, 1 and 1 gives 0.5, 0.75 and 0.75 seconds.
- **In one play**, the animations keep their relative lengths. The longest animation fills the part. A `runTime` of an animation, as in `m.Succession(m.FadeIn(a, { runTime: 0.3 }), m.FadeIn(b))`, is a relative length. `rateFunc` and `lagRatio` of `s.play` work as in Manim.
- **Errors.** A `runTime` of a play, or the seconds of a wait, that is not a number above 0 is an error at the line of the call: `s.play: runTime must be a number above 0`.
- **The longer one wins.** When the `say` is longer than the move, the picture holds until the `say` ends. When the move is longer (its seconds, or its parts at 0.5 seconds each), the narration waits: the audio gets silence before the next `say`, and the next `say` starts when the move ends. A wait at the end of the chapter makes the chapter longer.

A wait of 1 second or more is a warning at the move: `the narration waits 2.1 s for this move`, with the hint `give its say more words, or give the move fewer parts or a smaller share`. A move with plays that runs 3 times its Manim length, or more, is a warning at the move: `this move runs 4.5 s, 4.5 times its 1.0 s in Manim: it moves slowly`. Give the move a smaller share. For a slow motion on purpose, write its run times as in Manim, as `s.play(m.Rotate(square, m.TAU), { runTime: 4 })`. `aula check` prints these warnings, and `aula timeline` prints each one under its move. The player does not show them.

The same clock also gives three warnings on the density of the narration. They count the words that the narrator speaks: the words of the phonemes that the narrator gives to its model, after its text normalization. A number is its words (`1,024` is four words: "one thousand twenty-four"), a reading of `pronounce` or of the video lexicon is the words of its phonemes, and a mark alone (`—`) is no word. The seconds and the rate come from the narrator's word times. An estimate of the narration (no narrator) gives none of them.

- A paragraph of more than 45 spoken words (about 13 seconds) is a warning at the paragraph: `this paragraph speaks 66 words (19 s) with no pause`, with the hint `split it: 2 to 4 sentences, one idea, then a pause (a new paragraph); at most 45 words`. The narrator speaks a paragraph as one cue: the only pause in it is the pause after it.
- A chapter that speaks more than 185 words a minute is a warning at the chapter: `this chapter speaks 196 words a minute (204 words in 62 s)`, with the hint `cut words, not pauses: remove words, or split a long paragraph; at most 185 words a minute`. The rate is the words of the heading and of the paragraphs over the length of the chapter on the clock: the speech, the pauses after the cues (the pause between chapters too) and the narration waits. So it changes with the pauses of the engine.
- When one picture (a move or an embed under a `say`) stays over two or more `say` lines of a paragraph for more than 14 seconds of their speech, it is a warning at the last of these lines: `this picture holds for 15 s of speech across 2 spoken lines`, with the hint `add a show for a later spoken line, or shorten the words on this still picture`. The seconds come from the narrator's word times: from the first word of the first line to the start of the next picture's line, or to the end of the speech.

### A move starts a little before its words

Film editors cut the picture a little before the sound (a J-cut): the change then feels like the cause of the word, not a reply to it. A paragraph with a lead, `paragraph(notes, check, { lead })`, starts each of its moves `lead` seconds before the first word of its `say`. The `paragraph` of `@beff/aula-method` gives a lead of 0.1 seconds (6 frames), so each chapter of the method gets it with no change. The core `paragraph()` has no lead: its moves start on their first word.

- A move never starts before the end of the move before it, or of a clip, or before the card is docked (the first move of a chapter), or before the chapter start. When the lead does not fit, the move starts as early as it can.
- Only the start moves. The length of the move, its share of the `say`, the word times, the narration and the subtitles stay the same.
- The narration waits only for a move that ends after the first word of the next `say`, and the wait is from the new start. A lead never adds a wait.
- `check`, `preview`, `export`, `timeline` and the web app use the same start. A `preview` still of a move is the last frame before the next move starts. `timeline` prints each `show` at its start.
- The lead is a number of seconds of 0 or more. Any other value is an error at the paragraph: `paragraph: lead must be a number of 0 or more`.

To show two changes on two words, split the `say` at the second word and give each part its `show`. A second `show` under one `say` is an error: `show: the say above already has a move`.

Write about one spoken line for each picture change: the rules of the method warn on sparse and held pictures ([CLI](./cli.md#check)).

```ts
say`Now double the length of each side, and look at what happens to the area of the square.`,
show`three more unit squares grow beside it``40%`((s) => { // a say of 7 s: the move takes 2.8 s
  s.play(...more.map((t) => m.GrowFromCenter(t)));         // Manim 1 s:   0.77 s
  s.wait(0.5);                                             // Manim 0.5 s: 0.4 s, so the floor: 0.5 s
  s.play(area.animate.setColor(m.YELLOW), { runTime: 2 }); // Manim 2 s:   1.53 s
}),
say`Turn it.`,
show`the big square turns once, slowly``3s`((s) => {
  s.play(m.FadeIn(axis));                                  // Manim 1 s: 1 s
  s.play(m.Rotate(m.VGroup(first, ...more), m.TAU), { runTime: 2 }); // Manim 2 s: 2 s
}),
```

When its `say` takes 7 seconds, the first move takes 40% of it, 2.8 seconds, for 3.5 Manim seconds: the factor is 0.8. The wait gets 0.4 seconds, below the floor, so it takes 0.5 seconds. The two plays share the other 2.3 seconds as 1 to 2: 0.77 and 1.53 seconds. In whole frames at 60 frames a second, the three parts take 46, 30 and 92 frames. The second move lasts 3 seconds, and its Manim lengths add up to 3, so each run time is in seconds. Its `say` is shorter, so the narration waits for the move to end, and `check` warns at the move.

Outside a move (the card of a kit), Manim's run times are seconds. Refer to [Run times](./api.md#run-times).

## Upgrading

An old video may have `show` items with no timing. Each `show` needs one. Add `` `25%` `` after every note that has none: replace ``` show`note` ``` with ``` show`note``25%` ``` and ``` show`note`((s) => { … }) ``` with ``` show`note``25%`((s) => { … }) ```. One search-and-replace on the video folder does it: find `show\`([^\`]+)\`(?!\`)` and replace with `show\`$1\`\`25%\``. The result is only a start: review each move with `aula preview` and change the share where it is wrong. Refer to [How long a move takes](#how-long-a-move-takes).

## Updaters in a move

Give an updater `dt` only for motion that goes on in a hold (a flow, a spin). An object that follows other objects gets an updater without `dt`.

A move runs one time. aula knows the length of each part only when the move ends, so it records each part on a tape at the longest length that the part can get, then compresses the part to its final length. An updater has one of two clocks:

- **The clock of the move.** An updater with no `dt` (`alwaysRedraw`, `always`, `f(m) => …`) runs on the tape, between the frames of the animations, so it follows them exactly. An updater with `dt` runs there only with `{ clock: "move" }`: `mob.addUpdater((m, dt) => …, { clock: "move" })`. Its `dt` is then Manim seconds: in each part, it moves as far as in Manim (the Manim length of the part), so its speed on screen changes with the length of the part. `TracedPath`, `AnimatedBoundary` and `ChangeSpeed.addUpdater` follow other objects, so they use this clock.
- **The real clock.** Each other updater with `dt` (a pulse, a flow of dots, `alwaysShift`, `alwaysRotate`, `cycleAnimation`) does not run on the tape. When the move ends, it runs on the final frames of the move with real seconds. So its speed is the same in the move and in the hold after it.

The object of an updater on the real clock, and its members, are closed in a move from its first part (the first `s.play`, `s.wait()` or `s.fadeAll`). Before the first part, the move can read and change it: the move starts then on both clocks.

- A read or a change of it from the move code, after the first part, is an error at its line: `getCenter: this object runs on the real clock, so a move cannot read or change it after its first part`.
- An animation of it (`m.FadeOut(stream)`, or of a group that holds it) and an `s.fadeAll` that fades it are errors at the play: `s.play: this changes an object on the real clock in a move`. Keep it with `s.fadeAll({ keep })` when a fade of the canvas must leave it.
- Both errors share the same fix: animate a `ValueTracker` that its updater reads (for example a rate or an opacity), then `s.remove` the object. If the object does not move by itself in a hold, give it an updater without `dt`.
- `s.add` and `s.remove` of it work at each place in a move: it starts or stops on the next whole frame.
- A read of it from a group, from `s.getTopLevelMobjects()` or from another updater is not checked: it gives its state at the start of the move. An updater on the real clock that reads another mobject gets the state of that mobject at the end of the move. A `ValueTracker` (or `ComplexValueTracker`) that the move changes is replayed frame by frame while real-clock updaters run, in every part of the move, also when the move animates other objects. A real-clock updater reads the value of the tracker at each output frame, and keeps its own trackers (such as a phase that only the real-clock updater changes).

For continuous ambient motion (for example a flowing stream of dots), drive the phase from a real-clock `dt` updater on a `VGroup` of pooled dots, and animate `ValueTracker`s in moves for rate, density, or opacity:

```ts
const rate = m.ValueTracker(1);
const opacity = m.ValueTracker(1);
const phase = m.ValueTracker(0);
const dots = Array.from({ length: 8 }, () => m.Dot(m.ORIGIN, { radius: 0.06, color: m.YELLOW }));
const stream = m.VGroup(...dots).addUpdater(
  (_, dt) => {
    phase.incrementValue(rate.getValue() * dt);
    const op = opacity.getValue();
    dots.forEach((d, i) => {
      const t = (phase.getValue() + i / dots.length) % 1;
      d.moveTo([-3 + 6 * t, 0]);
      d.setFill(undefined, { opacity: op });
    });
  },
  { callUpdater: true },
);
```

Because the updater runs on the real clock, the stream keeps flowing through the hold after a `25%` move and through a `say` with no `show`, with no need to set the move timing to `100%`. Mutating a fixed pool of dots keeps one layer of the scene per dot (calling `become` inside a real-clock updater also works, but creates new layers on each frame).

To stop or fade the stream in a move that also animates something else, animate the trackers and remove the stream. Do not call `clearUpdaters` or `FadeOut` on it:

```ts
s.play(m.Create(valve));
s.play(rate.animate.setValue(0), opacity.animate.setValue(0));
s.remove(stream);
```

A line that follows two dots does not move by itself in a hold, so it needs no real clock. Give it an updater without `dt`, or `alwaysRedraw`:

```ts
const rope = m.alwaysRedraw(() => m.Line(a.getCenter(), b.getCenter()));
// later, in any part of a move:
s.play(m.FadeOut(rope));
```

A kit helper for ambient motion gives its `rate` and `opacity` trackers to the chapter. It has no `stop()` or `hide()` methods that change the object.

## Rules

- The text of an item is a tagged template on one line: ``say`…` ``, ``` show`…``25%` ```, ``` show`…``25%`((s) => { … }) ```. Write no `${…}` and no line break in it. The one exception is `pronounce` in a `say`: ``say`It is 4 ${pronounce("GB", { say: "gigabytes" })}.` `` (refer to [Narration](./narration.md#a-reading-that-depends-on-the-context)). Escape only a backtick, a backslash and `${`. A formatter does not move or change a template, and it does not break between the note and the timing. So ``grep -n 'say`'`` prints the script, ``grep -n 'show`'`` prints the storyboard with the timing of each move, ``grep -n 'show`.*`,$'`` prints the open moves, and ``` grep -n 'show`.*``[0-9.]*s`' ``` prints the moves that use seconds.
- The texts (`say` texts and notes) come first, and the functions after. The [aula method](../../packages/aula-method/METHOD.md) gives the assets of a video in their order: the script and the storyboard, then the animation.

The types give the shapes: `timeline` returns `TimelineItem[]`, `s` exists only in a move, and an item tag takes only a template: `say("…")` and ``say`…${x}…` `` do not compile. The only value that a `say` takes in a `${…}` is the value of `pronounce`. `say` returns a `SayTimelineItem`, which is a `TimelineItem`: so a `say` is also a valid `heading` of `AulaChapter` and `title` of `AulaVideo`, and a `show` or a `paragraph` there does not compile (and is an error when aula reads the video). A kit's own item tag calls `tagText(name, strings, ...values)`: it gives the written text, accepts the value of `pronounce`, and refuses every other `${…}`. ``show`note` `` with no timing is not an item, and ``show`note`((s) => { … })`` does not compile. A `${…}` that is not `pronounce`, or a line break in the text, is also an error when aula reads the chapter. The order rules are `check` findings: a `say` or `show` before the first `paragraph`, a `show` between a `paragraph` and its first `say`, and a paragraph with no `say`. A `say`, `show` or `paragraph` call while a move runs is an error. `aula check` and `aula preview` stop on these problems, with a diagnostic that gives the fix. Refer to [CLI](./cli.md#diagnostics).
