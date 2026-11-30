# Scenes

A scene is one chapter of a video. It holds the spoken script, the storyboard notes and the animations, in rows in time order.

## The scene module

<!-- snippet: packages/example-videos/examples/two-columns/a-bank-in-two-columns.ts -->
```ts
import { m, defineScene } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineScene(
  {
    heading: "A bank in two columns",
    metaphor: "the bank as a two-column balance sheet.",
  },
  (s) => {
    const LOANS = [kit.row("loans", 60, kit.ASSET)];
    const DEPOSITS = [kit.row("deposits", 45, kit.LIAB)];

    const sheet = kit.BalanceSheet([], [], {
      unit: 0.07,
      center: [0, 0.2],
      width: 3,
      gap: 0.5,
      headers: false,
    });
    s.add(sheet);

    kit.paragraph(s, {
      sources: [README],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "deposits", "equity"],
    });
    s.say("A bank owns loans. On the other side,");
    s.show("the loans block rises on the left, matched by gold equity on the right");
    s.play(sheet.to({ assets: LOANS }), { runTime: 0.8 });
    s.say("it owes deposits.");
    s.show("a deposits block slides under the equity, which shrinks to the gap above it");
    s.play(sheet.to({ assets: LOANS, liabilities: DEPOSITS }), { runTime: 0.8 });

    kit.paragraph(s, {
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: ["loans", "deposits", "equity"],
    });
    s.say("So");
    s.say("equity is the gap between them.");
    s.show("the gold equity block pulses");
    s.play(m.Indicate(sheet.block("equity")), { runTime: 0.8 });
  },
);
```

The module has imports, plain constants (source paths, numbers) and one `export default defineScene(chapter, body)`.

- A scene imports only `m` and `defineScene` from `@beff/lonim`. It also imports its kit and its own components as ordinary modules.
- Put every engine call in the body. The runner calls the body one time for each pass (the text pass, then the render pass), with a new `s`.
- The body uses no host API: no `Date`, no `Math.random`, no `console`. Two passes must write the same text.
- One file is one chapter. The heading of the chapter is the `heading` of `defineScene`. The project module imports the default export and lists it in the `chapters` of `defineProject`, in order. Refer to [Getting started](./getting-started.md#write-a-first-video).

## The calls

| Call                                    | Description                                                                                                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defineScene({ heading, metaphor }, body)` | The chapter heading, and the metaphor: the one picture that the chapter is built on.                                                                          |
| `s.paragraph()`                         | Starts a paragraph: one narration cue and one visual idea. Refer to [Paragraphs](#paragraphs).                                                                    |
| `s.say(text)`                           | The next words of the narration. The rows of a paragraph are joined with one space.                                                                              |
| `s.todo(note)`                          | A move with no animation yet. The note says what changes on screen. `lonim build` does not start while a `todo` is open.                                         |
| `s.show(note)`                          | A finished move. Its animation code follows it. A `show` with no `play` is a hold.                                                                                |
| `s.play(...animations, { runTime })`    | Plays the animations together. `runTime` is in seconds. The default is 1, as in Manim.                                                                            |
| `s.add(...mobjects)`, `s.remove(...mobjects)` | Puts objects on screen, or takes them off, with no animation.                                                                                               |
| `s.wait(duration)`                      | Holds the picture. The default is 1 second.                                                                                                                       |
| `s.fadeAll({ keep })`                   | Fades everything out, except the docked heading and the objects in `keep`.                                                                                        |
| `s.canvas()`                            | Everything on screen except the docked heading, as one group.                                                                                                     |
| `s.time`                                | The seconds since the chapter start. It is 0 in the text pass. The text must not depend on it.                                                                     |
| `s.text()`, `s.chapter`                 | The rows written so far, and the chapter's number and the number of chapters: for kit rules.                                                                      |
| `s.warn(code, message, at)`, `s.onEnd(fn)` | A kit finding (`W-KIT-*`), and a function to run when the body ends. Refer to [Kits](./kits.md#editorial-rules).                                               |

## Paragraphs

A paragraph is one narration cue: its `say` texts joined with one space. `s.paragraph()` takes no fields. The narration speaks the `say` texts as they are: lonim does not read Markdown or LaTeX in them.

Notes about a paragraph, such as its sources, are kit data. The example kit's `kit.paragraph(s, { sources, mechanism, labels })` calls `s.paragraph()` and checks its editorial rules: labels of a maximum of three words that do not repeat the narration, no slide words in notes, an attribution label for dashed shapes, a mechanism and sources for each paragraph, and a recap paragraph (`sources: ["recap"]`) at the end of the video. Refer to [Kits](./kits.md#editorial-rules).

## Timing on spoken words

The narration is the clock. You do not write times.

- A move is the lines from a `say` to the next `say`. The code of a move starts on the first word of its `say`.
- To start a move on a later word, split the `say` row at that word. Do not use cue numbers or quoted phrases.
- `s.play` advances the clock by its `runTime`. `lonim lint` flags code that starts more than 0.6 seconds after its first word (`W-LINT-LATE`). The chapter must not play longer than its narration (`E-SCENE-OVERRUN`).
- Before narration, `lonim check` and `lonim timeline` estimate the word times from the text, at approximately 17 characters a second. `lonim build` narrates first, then checks again with the real word times. Refer to [Narration](./narration.md#word-timings).

## Rules

- Write each `say`, `todo` and `show` on one line.
- Put all the code of a move below its note: its `const`, `add`, `play` and `remove`. Objects for the whole chapter go at the start of the body, before the first `paragraph`.
- Write the script and the notes before any animation code. The writer writes `say` and `todo` rows only.
- The scene author changes each `todo` to `show` and adds its code. The author does not change the words: `lonim guard <project> <git-ref>` compares the spoken text with a Git revision, for example `origin/main`.

Types describe shapes only: the chapter, a paragraph, options objects, `m.Point` and `m.Color`. Order and state rules are runtime checks. Examples are a `say` before the first `paragraph`, and an animation that plays two times. `lonim check` and `lonim lint` find them, with a diagnostic that gives the fix. Refer to [Errors](./errors.md).

## Why flat calls and not JSX

- Each line has one `say`, `show` or `todo`. Thus `grep -n 's\.say(' <scene>.ts` prints the script, and each finding has one line address.
- Animation is sequential and has state: each move changes the objects that the next move uses. JSX describes a tree, so each move would need its own closure.
- Node runs `.ts` files as they are. It does not run `.tsx` files.
