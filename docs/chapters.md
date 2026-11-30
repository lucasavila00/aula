# Chapters

A chapter is one part of a video, in one module. It holds the spoken script, the storyboard notes and the animations, in rows in time order.

## The chapter module

<!-- snippet: packages/example-videos/examples/two-columns/a-bank-in-two-columns.ts -->
```ts
import { m, defineChapter, say, show } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  rows: () => {
    const LOANS = [kit.row("loans", 60, kit.ASSET)];
    const DEPOSITS = [kit.row("deposits", 45, kit.LIAB)];

    const sheet = kit.BalanceSheet([], [], {
      unit: 0.07,
      center: [0, 0.2],
      width: 3,
      gap: 0.5,
      headers: false,
    });

    return [
      kit.paragraph({
        sources: [README],
        mechanism: "what a bank owns stands on the left, what it owes on the right.",
        labels: ["loans", "deposits", "equity"],
      }),
      say("A bank owns loans. On the other side,"),
      show("the loans block rises on the left, matched by gold equity on the right", (s) => {
        s.add(sheet);
        s.play(sheet.to({ assets: LOANS }), { runTime: 0.8 });
      }),
      say("it owes deposits."),
      show("a deposits block slides under the equity, which shrinks to the gap above it", (s) => {
        s.play(sheet.to({ assets: LOANS, liabilities: DEPOSITS }), { runTime: 0.8 });
      }),

      kit.paragraph({
        sources: ["recap"],
        mechanism: "equity is the difference between the columns.",
        labels: ["loans", "deposits", "equity"],
      }),
      say("So"),
      say("equity is the gap between them."),
      show("the gold equity block pulses", (s) => {
        s.play(m.Indicate(sheet.block("equity")), { runTime: 0.8 });
      }),
    ];
  },
});
```

The module has imports, plain constants (source paths, numbers) and one `export default defineChapter({ heading, metaphor, rows })`.

- A chapter imports `m`, `defineChapter` and the rows (`paragraph`, `say`, `show`) from `@beff/lonim`. It also imports its kit and its own components as ordinary modules.
- `rows` makes the objects of the chapter and returns the rows in time order.
- `rows` uses no host API: no `Date`, no `Math.random`, no `console`. Each call must return the same rows.
- One file is one chapter. The heading of the chapter is the `heading` of `defineChapter`. The project module imports the default export and lists it in the `chapters` of `defineProject`, in order. Refer to [Getting started](./getting-started.md#write-a-first-video).

## How lonim runs a chapter

1. lonim calls `rows` to read the chapter. Each call makes new objects and must return the same rows.
2. To read the text (`script`, `storyboard`, `check`, `narrate`, the web app), lonim uses the rows and calls no move.
3. To make the picture (`lint`, `render`, `chapter`, `build`), lonim then calls the moves in list order, each on the first word of its `say`.

## The calls

| Call | Description |
| --- | --- |
| `defineChapter({ heading, metaphor, rows })` | The chapter heading, the metaphor (the one picture that the chapter is built on), and `rows`: a function with no parameters that makes the objects of the chapter and returns the rows. |
| `paragraph(check?)` | Starts a paragraph: one narration cue and one visual idea. `check` is for kits. Refer to [Paragraphs](#paragraphs). |
| `say(text)` | The next words of the narration. The says of a paragraph are joined with one space. |
| `show(note, (s) => { … })` | A move. The note says what changes on screen. The function changes it. The move belongs to the `say` above it. |
| `show(note)` | An open move: no animation yet. `lonim lint`, `lonim render` and `lonim build` stop while a move is open (`E-CHAPTER-OPEN-MOVE`). |
| `show(note, () => {})` | A hold: the picture does not change. |

`s` is the scene of a move, as `self` in a Manim `construct`. Its type is `m.Scene`. A helper that plays takes it as a parameter: `const tidy = (s: m.Scene, leaving: m.Mobject[]) => …`.

| Scene call | Description |
| --- | --- |
| `s.play(...animations, { runTime })` | Plays the animations together. `runTime` is in seconds. The default is 1, as in Manim. |
| `s.add(...mobjects)`, `s.remove(...mobjects)` | Puts objects on screen, or takes them off, with no animation. |
| `s.wait(duration)` | Holds the picture. The default is 1 second. |
| `s.fadeAll({ keep })` | Fades everything out, except the docked heading and the objects in `keep`. |
| `s.canvas()` | Everything on screen except the docked heading, as one group. |
| `s.time` | The seconds since the chapter start. |
| `s.warn(code, message, at)` | A kit finding on the picture (`W-KIT-*`). `lonim lint` prints it. Refer to [Kits](./kits.md#editorial-rules). |

## State across moves

- Objects for the whole chapter: `const` before `return [`.
- An object that a move makes and a later move uses: `let name: Type;` before `return [`, and the move assigns it.
- A `const` inside a move is local to the move.
- The moves run in list order, so the state at a move is what the moves above it made.

lonim calls `rows` again for each run, so no state stays between runs.

## Paragraphs

A paragraph is one narration cue: its `say` texts joined with one space. The narration speaks the `say` texts as they are: lonim does not read Markdown or LaTeX in them.

Notes about a paragraph, such as its sources, are kit data. The example kit's `kit.paragraph({ sources, mechanism, labels })` returns a `paragraph` row with a check of its editorial rules: labels of a maximum of three words that do not repeat the narration, no slide words in notes, an attribution label for dashed shapes, a mechanism and sources for each paragraph, and a recap paragraph (`sources: ["recap"]`) at the end of the video. Refer to [Kits](./kits.md#editorial-rules).

## Timing on spoken words

The narration is the clock. You do not write times.

- A move starts on the first word of the `say` above it.
- To start a move on a later word, split the `say` at that word. Do not use cue numbers or quoted phrases.
- `s.play` advances the clock by its `runTime`. `lonim lint` flags a move that starts more than 0.6 seconds after the first word of its `say` (`W-LINT-LATE`). The chapter must not play longer than its narration (`E-CHAPTER-OVERRUN`).
- Before narration, `lonim check` and `lonim timeline` estimate the word times from the text, at approximately 17 characters a second. `lonim build` narrates first, then checks again with the real word times. Refer to [Narration](./narration.md#word-timings).

## Rules

- Write each `paragraph`, `say` and `show` at the start of a line, with one string literal. Then `grep -n 'say("'` prints the script, `grep -n 'show("'` prints the storyboard, and `grep -n 'show(".*"),$'` prints the open moves.
- Write the script and the notes before any animation code. The writer writes `paragraph`, `say` and `show(note)` rows only.
- The animator adds the function to each `show`. The animator does not change the strings. To do a picture again, delete the function and change the note.

The types give the shapes: `rows` returns `Row[]`, and `s` exists only in a move. The order rules are `check` findings: a `say` or `show` before the first `paragraph` (`E-CHAPTER-NO-PARAGRAPH`), and a paragraph with no `say` (`E-CHAPTER-EMPTY-PARAGRAPH`). A `say`, `show` or `paragraph` call while a move runs is the error `E-CHAPTER-ROW-IN-MOVE`. `lonim check` and `lonim lint` find these problems, with a diagnostic that gives the fix. Refer to [Errors](./errors.md).
