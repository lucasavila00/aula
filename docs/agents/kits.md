# Kits

A kit is a userspace package of components, a palette, a `theme` and a `lexicon`. aula ships no kit: each repository writes its own. [`example-kit`](../../packages/example-kit) is the reference. It has only what the example projects need.

A kit imports `m` from `@beff/aula`, as a chapter does. It exports one namespace object, as `example-kit` exports `kit`:

```ts
// The example kit: one namespace object, `kit`, like `m` of @beff/aula. A chapter writes
// `import { kit } from "example-kit"` and `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// A project gives `theme` to defineProject({ theme }), and spreads `lexicon` into its own:
// defineProject({ lexicon: { ...lexicon } }).
export { theme } from "./palette.ts";
export { lexicon } from "./lexicon.ts";
```

## Components are plain functions

A component is an exported function that returns a Mobject. Its optional arguments are one last options object:

1. Export an options interface. It gives the names, the types and the doc comments.
2. Write one defaults object with the default values.
3. Merge the argument over the defaults: `{ ...DEFAULTS, ...given }`. TypeScript checks the options in the chapter.

```ts
export interface FigureOptions {
  color: m.Color;
  scale: number;
  /** The name underneath. `null`: no name. */
  label: string | null;
  /** The font size of the label. */
  size: number;
  /** The fill opacity. */
  fill: number;
}

const FIGURE: FigureOptions = {
  color: VIOLET,
  scale: 1.0,
  label: null,
  size: 17.0,
  fill: 0.85,
};

/** A person: head and shoulders, with an optional label underneath. Child 0 is the glyph. */
export function figure(given: Partial<FigureOptions> = {}): m.Mobject {
  const o = { ...FIGURE, ...given };
  const head = m
    .Circle({ radius: 0.13 })
    .setFill(o.color, { opacity: o.fill })
    .setStroke(o.color, { width: 0.0, opacity: 1.0 });
  const shoulders = m
    .AnnularSector({ innerRadius: 0.0, outerRadius: 0.24, angle: Math.PI, startAngle: 0.0 })
    .setFill(o.color, { opacity: o.fill })
    .setStroke(o.color, { width: 0.0, opacity: 1.0 })
    .nextTo(head, m.DOWN, { buff: 0.04 });
  const body = m.VGroup(head, shoulders).scale(o.scale);
  const group = m.VGroup(body);
  if (o.label !== null) {
    group.add(m.Text(o.label, { fontSize: o.size, color: o.color }).nextTo(body, m.DOWN, { buff: 0.08 }));
  }
  return group;
}
```

Names follow Manim: functions and methods are camelCase. A component starts with a capital letter when it works as a Manim class (`BalanceSheet`, `Slot`).

## Components with methods

A component with methods is its group with the methods added: `Object.assign(group, methods)`. It works as a Mobject, and it has the `methods`. TypeScript checks the names. Type the methods with an exported type:

```ts
/** A stream of dots: the methods of `Stream`. */
export type StreamComponent = m.Mobject & {
  /** The group of dots. */
  mob(): m.Mobject;
  /** A new speed factor (0 stops the dots in place). */
  setRate(rate: number): StreamComponent;
  /** Removes the updater: the dots stay where they are. */
  stop(): StreamComponent;
  /** A stream along `points` that carries `share` of this one's flow: that share of the
   * dots, at the same speed. */
  branch(points: m.Point[], share: number): StreamComponent;
  /** Stops and makes invisible (safe to leave in the chapter). */
  hide(): StreamComponent;
};

/** Dots flowing continuously along a polyline while the chapter plays or holds. They fade in
 * and out at the ends. Methods: mob(), setRate(rate) (0 stops the dots in place),
 * stop() (removes the updater; fade the stream out after it), branch(points, share)
 * (a new Stream with that share of the dots), hide() (stops and hides it). */
export function Stream(points: m.Point[], color: m.Color, given: Partial<StreamOptions> = {}): StreamComponent {
  const opts = { ...STREAM, ...given };
  const dots = Array.from({ length: opts.dots }, () => m.Dot(m.ORIGIN, { radius: opts.radius, color }));
  const group = m.VGroup(...dots);
  const flow: Flow = { path: m.Polyline(...points), color, opts: { ...opts }, phase: 0.0, visible: true };
  group.addUpdater(
    (g, dt) => {
      flow.phase = remEuclid(flow.phase + (dt * flow.opts.rate) / flow.opts.period, 1.0);
      place(g, flow);
    },
    { callUpdater: true },
  );
  const self: StreamComponent = Object.assign(group, {
    mob: () => group,
    setRate(rate: number) {
      flow.opts.rate = rate;
      return self;
    },
    stop() {
      group.clearUpdaters();
      return self;
    },
    branch(along: m.Point[], share: number) {
      const x = flow.opts.dots * share;
      const rounded = x >= 0 ? Math.round(x) : 0; // `as usize` saturates negatives to 0
      const n = Math.max(rounded, 1);
      return Stream(along, flow.color, { ...flow.opts, dots: n });
    },
    hide() {
      flow.visible = false;
      group.clearUpdaters();
      group.setOpacity(0.0);
      return self;
    },
  });
  return self;
}
```

## Geometry after a scale or a move

A layout, such as the `recap` of the example kit, scales and moves a component's drawing. It does not tell the component. A component that keeps numbers about its geometry reads them again from its drawing. The example kit's `follower` compares one part with its last place and size:

```ts
/** A function that compares `anchor` (a part that only a scale or a move changes, such as a
 * floor line) with the last call. When the anchor was scaled and moved (a recap, a shift),
 * it calls `update(scale, oldCenter, newCenter)` one time. A component calls it before it
 * reads its own geometry. */
export function follower(
  anchor: m.Mobject,
  update: (scale: number, oldCenter: m.Point, newCenter: m.Point) => void,
): () => void {
  let center = anchor.getCenter();
  let width = anchor.width;
  return () => {
    const now = anchor.getCenter();
    const w = anchor.width;
    if (now[0] === center[0] && now[1] === center[1] && w === width) return;
    update(w / width, center, now);
    center = now;
    width = w;
  };
}
```

## Domain checks

A kit knows rules that aula does not know. Report them with these tools:

- `throw new Error(message)` stops the chapter. The diagnostic is an error at the chapter line, with the message and the kit frames. Name the function, the wrong value and the rule in the message. Check only what the types cannot say: TypeScript checks the types of the arguments. For example, a recap must hold its objects in its columns, and each panel must stay readable:

```ts
const held = columns.reduce((a, c) => a + c, 0);
if (held !== n) {
  throw new Error(
    `${where}: columns [${columns.join(", ")}] hold ${held} objects, but ${n} were given; the column counts must add up to the number of objects`,
  );
}
if (n > 3 || !columns.every((c) => c <= 2)) {
  throw new Error(
    `${where}: ${n} objects in columns [${columns.join(", ")}] are too small to read; use at most three objects and at most two per column`,
  );
}
```

### Editorial rules

aula checks only the structure of the chapters and the layout of their pictures. A kit chooses its own style rules, and reports them in two ways:

- A rule on the text is a paragraph check. `paragraph(notes, check)` takes the notes of the paragraph (plain data that `aula timeline` prints) and one function. aula calls it one time, when the chapter is checked (`aula check`, `checkChapter`), with the paragraph and the chapter text, and reports the findings that it returns. `aula check` prints each finding with its `file:line:col`.
- A rule on the picture reports from a move with `s.warn(message, at?)`. It reads the Mobjects that the kit made. `aula check` prints it.

```ts
/** One kit finding: a warning that `aula check` prints. */
export interface Finding {
  message: string;
  /** The default is the line of the paragraph. */
  at?: Location;
}

/** A kit's rules on one paragraph: aula calls it one time, when the rows are complete. */
export type Check = (p: CheckedParagraph, chapter: CheckedChapter) => Finding[];
```

The paragraph is a `CheckedParagraph`: its place, its index, its notes, its says, its moves and its `screen`. `screen.instants` are the instants of the paragraph, one for each animation that changes the screen. An instant has `place`, the line of the move (its `show`) whose animation ended there, `texts`, the texts on screen at the end of the animation (`m.Text`, not `m.Code` or `m.MathTex`), one for each text object, and `dashed`, the dashed shapes on screen (`m.DashedVMobject`, `m.DashedLine`). Each has `id`, the same for the same object in every instant, `place`, the line of the call that first showed it, `low` and `high`, the corners of its bounds at that instant, and `opacity`, from 0 to 1: the largest fill opacity of the letters of a text, or the largest stroke opacity of the dashes of a dashed shape. The moves run only when the chapter is checked or drawn, so when it is only read, there are no instants. The chapter is a `CheckedChapter`: its text, its number and the number of chapters. A finding is a message that says the fix.

### The paragraph of the method

The framework package `@beff/aula-method` has one set of editorial rules, with the steps of [its skill](../../packages/aula-method/SKILL.md) and [its rules](../../packages/aula-method/RULES.md). Its `paragraph` is a tag: its text is the mechanism, and it takes the other notes of the paragraph:

```ts
/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it, or `["recap"]` for a paragraph that only repeats earlier
   * ones. A source with no space and no `://`, and with a `/` or a `.`, is a path from the
   * working directory, and it must be a file. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
}

/** ``paragraph`mechanism`({ sources })``: a paragraph with its notes, a core paragraph
 * row. The text of the tag is the mechanism: one line, with no `${…}`. `aula timeline` prints the
 * notes. Each finding is a warning at the paragraph's line. The default check is `findings`. */
export function paragraph(
  strings: TemplateStringsArray,
): (notes: Omit<ParagraphNotes, "mechanism">, check?: Check) => Row;
```

A chapter writes ``paragraph`mechanism`({ sources })`` in place of the core `paragraph()`. The default check, `findings`, gives these warnings:

- The paragraph has no mechanism.
- The paragraph has no sources. Give its sources, or `["recap"]`.
- A path in `sources` is not a file (refer to [Check the sources](#check-the-sources)).
- A text on screen has more than three words, or repeats three words of the narration.
- More than eight texts are on screen at the end of an animation of a move, for example `12 labels on screen (about 8 at most)`. A text counts while its opacity is more than half. The warning is at the move.
- A dashed shape has no attribution text near it. A tag counts when one of its words is a kind of view (view, claim, forecast, estimate, proposed, plan, planned, external, schematic, expected, alleged, or the phrase "not measured"), or when a possessive names an owner (`Smith's view`, `PBS team's plan`, `IMF staff's`). The kind is a whole word, so `planet` does not count, and `the team's` names no owner.
- The project does not end with a recap paragraph (`sources: ["recap"]`).

### Add domain checks to the paragraph

A kit or a project adds its own rules in code. It exports its own `paragraph` tag, which passes the tag's `strings` to the method's `paragraph` and gives it a check: ``paragraph`…`(notes, check)``. The check calls `findings` and adds findings, or removes them. The method has no settings. The bank example project adds its accounting rule, in [paragraph.ts](../../examples/bank-funding-and-solvency/paragraph.ts):

```ts
/** ``paragraph`mechanism`({ sources })``: a paragraph with its notes, the method's
 * checks and the accounting rule. */
export function paragraph(strings: TemplateStringsArray): (notes: Omit<ParagraphNotes, "mechanism">) => Row {
  const method = row(strings);
  const mechanism = strings[0] ?? "";
  return (notes) => method(notes, (p, chapter) => [...findings(p, chapter, { mechanism, ...notes }), ...accounting(p)]);
}
```

A chapter of the bank project writes ``paragraph`mechanism`({ sources })`` with this `paragraph`. The check is a pure function of data. aula calls it one time, when the chapter is checked, so a test checks a chapter with `checkChapter` (refer to [Tests](#tests)). It needs no narration.

### Check the sources

A paragraph check gets `chapter.exists(path)`: true when `path`, from the working directory, is a file. The CLI reads the file system (`Host.exists`). The web app has no files, so it gives true. The `findings` of the method use it: each path in a paragraph's `sources` must be a file. A source is a path when it has no space and no `://`, and it has a `/` or a `.`. So `recap`, URLs and free text are not checked. `aula check` reports a missing path at the line of the paragraph:

```text
warning: "notes/court.md": this path is not a file: correct the path or add the file
  --> projects/bank/the-court.ts:56:7
```

Run `aula check` from the folder that the paths start from, such as the repository root.

## Themes

The default card, `m.card`, draws the chrome: the title card, the chapter cards and the docked heading. The `theme` gives their colours and text sizes, and the colour of the frame (`background`). A kit exports it, and each project gives it to `defineProject({ theme })`. With no `theme`, a project has the default theme, `m.theme`. Refer to [Getting started](./getting-started.md#make-a-first-project).

A kit spreads `m.theme` and gives the colours of its palette. It keeps the default text sizes:

```ts
/** The theme of the chrome (title card, chapter card, docked heading): the default theme,
 * `m.theme`, in the colours of this palette. A project gives it to `defineProject({ theme })`. */
export const theme: m.Theme = { ...m.theme, background: BG, heading: INK, accent: EQUITY, docked: DIM };
```

| Field | Default | What it sets |
| --- | --- | --- |
| `background` | `#0F1318` | The colour of the frame. |
| `heading` | `#ECE7DC` | The big heading of the card. |
| `accent` | `#E9B04A` | The kicker and the rule of the card, and the docked chapter number. |
| `docked` | `#7E8A96` | The docked heading. |
| `headingSize` | 52 | The font size of the big heading. |
| `kickerSize` | 20 | The font size of the kicker. |
| `dockedSize` | 24 | The font size of the docked heading. |
| `numberSize` | 16 | The font size of the docked chapter number. |

Keep one meaning for each colour in all projects. Write the meanings in the palette's doc comment.

## Lexicon

A kit can export a `lexicon`: the words of its domain that misaki reads badly, each with its reading (refer to [Narration](./narration.md#the-project-lexicon)). A project spreads it into the `lexicon` of `defineProject`, and adds its own words after it. The lexicon applies to each `say`, to the title and to each heading. A key of the project replaces the same key of the kit. `example-kit` exports the Manim names that the example projects use:

```ts
import type { Lexicon } from "@beff/aula";

export const lexicon: Lexicon = {
  Mobject: { say: "M object" },
  Mobjects: { say: "M objects" },
  VMobject: { say: "V M object" },
  VMobjects: { say: "V M objects" },
  VGroup: { say: "V group" },
  MathTex: { say: "math tek" },
  addUpdater: { say: "add updater" },
};
```

The match is the whole word in the same case, so a plural (`Mobjects`) is a key of its own. Put only words that have one reading in each project of the kit. A word whose reading changes with the context uses `pronounce` in a `say`: a `say` row, or a title or a heading that is a `say`.

## Replace the card

`m.card` is the default card of every project: the big heading while the heading is spoken, then the heading docks in the top left with its number. A kit or a project can give another card to `defineProject({ card })`. A card is a function of the scene and the `Heading`, and it draws with `m`, as a move does:

```ts
import { defineProject, m } from "@beff/aula";

/** The default card, with the number above the heading. */
const card: m.Card = (s, heading) => {
  const number = `${heading.chapter} of ${heading.count}`;
  const big = m.chapterCard(heading.title, heading.chapter > 0 ? number : "", heading.theme);
  s.wait(Math.max(0, heading.start - s.time));
  heading.chrome(big);
  s.play(m.FadeIn(big), { runTime: 0.8 });
  s.wait(Math.max(0, heading.end + 0.3 - s.time));
  s.play(big.animate.scale(0.45).toCorner(m.UL, { buff: 0.35 }), { runTime: 0.7 });
};

export default defineProject({ title, theme, card, chapters: [chapter] });
```

The `Heading` has:

- `title`: the heading of the chapter, or the project title on the title card (chapter 0), as written: a `pronounce` word of a title or a heading is its written word, and only the narrator speaks the reading.
- `chapter`: the number of the chapter, from 1, or 0 for the title card. `count`: the number of chapters.
- `theme`: the `theme` of the project.
- `start` and `end`: the seconds where the speech of the heading starts and ends.
- `chrome(...mobjects)`: makes the objects the chrome. `s.fadeAll`, `s.clear`, `s.canvas()` and `s.getTopLevelMobjects()` leave them, and the reading checks skip them. The overlap checks see them. Each call replaces the list. Call it before the first play that shows them.

aula calls the card after the header of each chapter, and on the title card, only when it draws the chapter. The card must end before the first word of the first paragraph: a later end makes the narration wait. `m.chapterCard(title, kicker, theme)` and `m.dockedHeading(title, number, theme)` are the two pictures of the default card, for a card that keeps one of them.

## Where a component goes

- A picture that only one project uses stays with that project, as an ordinary module that its chapters import.
- When a second project needs it, move it to the kit, and call it as `kit.<Name>`. Recurring metaphors are kit components. Do not copy them between chapters.
- Kit files import other kit files with a relative path (`./palette.ts`).
- Kit and chapter edits need no compile step.

## Tests

Kit tests use [Vitest](https://vitest.dev). The engine loads on its first use, not when a module imports `@beff/aula`. The CLI and the web app load it before they run a project. A test calls the engine directly, so it loads the engine first: call `await loadEngine()` of `@beff/aula/run` in a Vitest setup file (`setupFiles` in `vitest.config.ts`), or in `beforeAll`. Before the load, each call to the engine fails with "the aula engine is not loaded". This repository's setup file is `packages/dev-scripts/engine-setup.ts`.

A component needs no chapter, so most tests need no other setup:

```ts
import { expect, test } from "vitest";
import { m } from "@beff/aula";

import { kit } from "./index.ts";

test("three panels at most", () => {
  const [a, b, c] = [
    m.Rectangle({ width: 1.0, height: 1.0 }),
    m.Rectangle({ width: 2.0, height: 1.0 }),
    m.Rectangle({ width: 1.0, height: 1.0 }),
  ];
  expect(kit.recap([a, b, c], {}).length).toBe(3);
  expect(kit.recap([a, b, c], { columns: [2, 1] }).length).toBe(3);
  expect(() => kit.recap([a, b, c, m.Rectangle({ width: 1.0, height: 1.0 })], {})).toThrow(/too small to read/);
  expect(() => kit.recap([a, b], { columns: [2, 1] })).toThrow(/must add up/);
});

test("a sheet follows its recap panel", () => {
  const sheet = kit.BalanceSheet([kit.row("loans", 60, kit.ASSET)], [kit.row("deposits", 40, kit.LIAB)]);
  kit.placeRecap([sheet], {});
  const loans = sheet.block("loans").submobjects[0]!;
  expect(sheet.top("a")).toBeCloseTo(loans.top(), 6);
  expect(sheet.x("a")).toBeCloseTo(loans.getX(), 6);
  expect(sheet.span("loans")[0]).toBeCloseTo(loans.bottom(), 6);
});
```

To test a full chapter, call `readChapter(project, number)` from `@beff/aula`, as the CLI does. It needs no narration and no files, and it calls no move. It gives `{ ok, diagnostics, value }`: `value` is the chapter's text, and `diagnostics` are its text problems. To run its moves and its paragraph checks, as `aula check` does, call `checkChapter(project, number)`. It needs no narration and no clock. It gives `{ ok, diagnostics }`: the text problems, the checks of the picture, the kit findings and the paragraph checks. `renderChapter(project, number, { narration })` only draws on a narration, and it runs no paragraph check.

```ts
import { expect, test } from "vitest";
import { checkChapter, readChapter } from "@beff/aula";

import project from "../../examples/two-columns/index.ts";

test("the chapter reads with its heading and its moves", () => {
  const { value: text, diagnostics } = readChapter(project, 1);
  const moves = text?.paragraphs.map((p) => p.moves.map((move) => `${move.done ? "show" : "open"}: ${move.note}`));
  expect({ heading: text?.heading, moves, diagnostics }).toMatchInlineSnapshot(`
    {
      "diagnostics": [],
      "heading": "A bank in two columns",
      "moves": [
        [
          "show: the loans block rises on the left, matched by gold equity on the right",
          "show: a deposits block slides under the equity, which shrinks to the gap above it",
        ],
        [
          "show: the gold equity block pulses",
        ],
      ],
    }
  `);
});

test("the chapter passes its checks", () => {
  expect(checkChapter(project, 1).diagnostics).toEqual([]);
});
```
