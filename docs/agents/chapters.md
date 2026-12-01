# Chapters

This page is for the agent that writes chapters. The production steps are in the [skill of `@beff/aula-method`](../../packages/aula-method/SKILL.md).

A chapter is one part of a project, in one module. It holds the spoken script, the storyboard notes and the animations, in rows in time order.

## The chapter module

```ts
import { m, defineChapter, paragraph, say, show } from "@beff/aula";

/** A unit square at `center`. */
const tile = (center: m.Point) => m.Square({ sideLength: 1 }).setFill(m.YELLOW, { opacity: 0.5 }).moveTo(center);

export default defineChapter({
  heading: "Double the side",
  metaphor: "a square tiled with unit squares.",
  rows: () => {
    const first = tile([-0.5, 0.5]);
    const more = [tile([0.5, 0.5]), tile([-0.5, -0.5]), tile([0.5, -0.5])];
    const area = m.Text("area 1", { fontSize: 36 }).moveTo([0, -1.6]);

    return [
      paragraph(),
      say`A square with sides of one unit has an area of one.`,
      show`a yellow unit square fades in, with its area under it`((s) => {
        s.play(m.FadeIn(first), m.FadeIn(area), { runTime: 0.8 });
      }),

      paragraph(),
      say`Now double the length of each side.`,
      show`three more unit squares grow beside it, into a square of side two`((s) => {
        s.play(...more.map((t) => m.GrowFromCenter(t)), { runTime: 0.8 });
      }),
      say`The new square holds four unit squares, so its area is four.`,
      show`the area under the square changes from one to four`((s) => {
        s.play(m.Transform(area, m.Text("area 4", { fontSize: 36 }).moveTo([0, -1.6])), { runTime: 0.8 });
      }),
    ];
  },
});
```

The module has imports, plain constants (source paths, numbers) and one `export default defineChapter({ heading, metaphor, rows })`.

- A chapter imports `m`, `defineChapter` and the rows (`paragraph`, `say`, `show`) from `@beff/aula`. It also imports its kit and its own components as ordinary modules.
- `rows` makes the objects of the chapter and returns the rows in time order.
- `rows` uses no host API: no `Date`, no `Math.random`, no `console`. Each call must return the same rows.
- One file is one chapter. The heading of the chapter is the `heading` of `defineChapter`. The project module imports the default export and lists it in the `chapters` of `defineProject`, in order. Refer to [Getting started](./getting-started.md#write-a-first-project).

## How aula runs a chapter

1. aula calls `rows` to read the chapter. Each call makes new objects and must return the same rows.
2. To read the text (`script`, `timeline`, the text rules of `check`, the narration, the web app), aula uses the rows and calls no move.
3. To make the picture (`check`, `preview`, `render`), aula then calls the moves in list order, each on the first word of its `say`.

## The title card, the chapter cards and the docked heading

aula draws these for every video. A chapter does not draw them. The card of the standard library (`std.card`) draws them, and a project can replace it (refer to [Kits](./kits.md#replace-the-card)).

- The title card is chapter 0. It shows the title of the project while the narration speaks it.
- Each chapter starts with its chapter card: the `heading` of `defineChapter` and the chapter number, such as `01 / 05`.
- After the card, the heading and the number dock at the top-left, and stay there while the chapter plays. Keep the picture below them.

The `theme` of the project gives their colours and text sizes. The card gives their layout and their motion. Refer to [Kits](./kits.md#themes).

## The calls

| Call | Description |
| --- | --- |
| `defineChapter({ heading, metaphor, rows })` | The chapter heading, the metaphor (the one picture that the chapter is built on), and `rows`: a function with no parameters that makes the objects of the chapter and returns the rows. |
| `paragraph(notes?, check?)` | Starts a paragraph: one narration cue and one visual idea. `notes` and `check` are for kits. Refer to [Paragraphs](#paragraphs). |
| ``say`text` `` | The next words of the narration. The says of a paragraph are joined with one space. |
| ``show`note`((s) => { … })`` | A move. The note says what changes on screen. The function changes it. The move belongs to the `say` above it. |
| ``show`note` `` | An open move: no animation yet. It runs as a hold. `aula check` counts the open moves. |
| ``show`note`(() => {})`` | A hold: the picture does not change. |

`s` is the scene of a move, as `self` in a Manim `construct`. Its type is `m.Scene`. A helper that plays takes it as a parameter: `const tidy = (s: m.Scene, leaving: m.Mobject[]) => …`.

| Scene call | Description |
| --- | --- |
| `s.play(...animations, { runTime })` | Plays the animations together, until the longest ends. `runTime` is in seconds: it replaces the run time of every animation. Refer to [Run times](./api.md#run-times). |
| `s.add(...mobjects)`, `s.remove(...mobjects)` | Puts objects on screen, or takes them off, with no animation. |
| `s.bringToFront(...mobjects)`, `s.bringToBack(...mobjects)` | Draws the objects over, or under, all the others, in their order. An object that is not on screen is added. `bringToFront` is the same as `add`, as in Manim. |
| `s.wait(duration)` | Holds the picture. The default is 1 second. |
| `s.fadeAll({ keep })` | Fades everything out, except the docked heading and the objects in `keep`. |
| `s.canvas()` | Everything on screen except the docked heading, as one group. |
| `s.time` | The seconds since the chapter start. |
| `s.warn(message, at)` | A kit finding on the picture: a warning with a message that says the fix. `aula check` prints it. Refer to [Kits](./kits.md#editorial-rules). |

## State across moves

- Objects for the whole chapter: `const` before `return [`.
- An object that a move makes and a later move uses: `let name: Type;` before `return [`, and the move assigns it.
- A `const` inside a move is local to the move.
- The moves run in list order, so the state at a move is what the moves above it made.

aula calls `rows` again for each run, so no state stays between runs.

## Paragraphs

A paragraph is one narration cue: its `say` texts joined with one space. The narration speaks the `say` texts as they are: aula does not read Markdown or LaTeX in them.

`paragraph()` takes no notes. A kit can give it notes (a record of strings and lists of strings, which `timeline` prints) and a check. The ``paragraph`mechanism`({ sources })`` of `@beff/aula-method` is such a row, with the checks of the method. aula calls the check when the rows are complete, and prints the findings that it returns. Refer to [Kits](./kits.md#editorial-rules).

## Timing on spoken words

The narration is the clock. You do not write times.

- A move starts on the first word of the `say` above it. This rule has no exception.
- Each `show` is below a `say` of its paragraph. A chapter has no move before its first `say`. The opening picture is the `show` below the first `say`.
- To start a move on a later word, split the `say` at that word. Do not use cue numbers or quoted phrases.
- `s.play` advances the clock by the run time of its longest animation. `aula check` flags a move that starts more than 0.6 seconds after the first word of its `say`. The chapter must not play longer than its narration: that is an error.
- Each paragraph changes the picture: it has a minimum of one `show`.
- The moves of one paragraph start a minimum of 1.2 seconds apart, so that each change is seen. To get more time between two moves, put more words between them.
- The start of a chapter is not empty. The screen holds for a 1.4-second lead-in, then the heading card fades in while the heading is spoken. The card is docked 1.0 second after the heading ends. The first word of the first paragraph comes 1.1 seconds after the heading ends. So the first move starts 0.1 second after the card is docked. If the first word comes before the card is docked, the first move starts when the card is docked.
- `aula check`, `aula preview` and `aula timeline` use the word times of Kokoro's duration predictor, with no audio. The clock adds the same pauses as the narration: 1.7 seconds after the title, 1.1 seconds after a heading and 0.25 second after a paragraph. `aula web` narrates and draws on the real word times. The length of a cue on the two clocks differs by median 0.08 seconds, maximum 0.30 seconds. Refer to [Narration](./narration.md#word-timings).

## Rules

- The text of a row is a tagged template on one line: ``say`…` ``, ``show`…` ``, ``show`…`((s) => { … })``. Write no `${…}` and no line break in it. Escape only a backtick, a backslash and `${`. A formatter does not move or change a template, so ``grep -n 'say`'`` prints the script, ``grep -n 'show`'`` prints the storyboard, and ``grep -n 'show`.*`,$'`` prints the open moves.
- The texts (`say` texts and notes) come first, and the functions after. The [production skill](../../packages/aula-method/SKILL.md) gives the steps and who edits what.

The types give the shapes: `rows` returns `Row[]`, `s` exists only in a move, and a row tag takes only a template: `say("…")` and ``say`…${x}…` `` do not compile. A `${…}` or a line break in the text is also an error when aula reads the chapter. The order rules are `check` findings: a `say` or `show` before the first `paragraph`, a `show` between a `paragraph` and its first `say`, and a paragraph with no `say`. A `say`, `show` or `paragraph` call while a move runs is an error. `aula check` and `aula preview` stop on these problems, with a diagnostic that gives the fix. Refer to [CLI](./cli.md#diagnostics).
