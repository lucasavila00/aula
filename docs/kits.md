# Kits

A kit is a userspace package of components, a palette and a `theme`. lonim ships no kit: each workspace writes its own. [`packages/example-kit`](../packages/example-kit) is the reference. It has only what the example videos need.

A kit imports `m` from `@beff/lonim`, as a chapter does. It exports one namespace object, as `example-kit` exports `kit`:

<!-- snippet: packages/example-kit/index.ts -->
```ts
// The example kit: one namespace object, `kit`, like `m` of @beff/lonim. A chapter writes
// `import { kit } from "example-kit"` and `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// The theme module of the lonim config (package.json "lonim".theme) exports `theme`.
export { theme } from "./palette.ts";
```

## Components are plain functions

A component is an exported function that returns a Mobject. Its optional arguments are one last options object:

1. Export an options interface. It gives the names, the types and the doc comments.
2. Write one defaults object with the default values.
3. Merge the argument over the defaults: `{ ...DEFAULTS, ...given }`. TypeScript checks the options in the chapter.

<!-- snippet: packages/example-kit/glyphs.ts#FigureOptions,FIGURE,figure -->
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

`m.component(name, mob, methods)` makes a component. It works as a Mobject (its group `mob`), and it has the `methods`. A read of a property that it does not have is an error (`E-KIT-UNKNOWN-NAME`) with the near names. Type the methods with an exported type:

<!-- snippet: packages/example-kit/flows.ts#StreamComponent,Stream -->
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
  const dots = Array.from({ length: opts.dots }, () =>
    m
      .Circle({ radius: opts.radius })
      .setFill(color, { opacity: 1.0 })
      .setStroke(color, { width: 0.0, opacity: 1.0 })
      .named("Dot"),
  );
  const group = m.VGroup(...dots);
  dimOk(group); // dots fade in and out by design
  const flow: Flow = { path: m.Polyline(...points), color, opts: { ...opts }, phase: 0.0, visible: true };
  group.addUpdater(
    (g, dt) => {
      flow.phase = remEuclid(flow.phase + (dt * flow.opts.rate) / flow.opts.period, 1.0);
      place(g, flow);
    },
    { callUpdater: true },
  );
  const self: StreamComponent = m.component("Stream", group, {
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

<!-- snippet: packages/example-kit/follow.ts#follower -->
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

A kit knows rules that lonim does not know. Report them with these tools:

- `m.fail(code, message, { got, allowed })` stops the chapter with a diagnostic at the chapter line. Use a code of the form `E-KIT-<COMPONENT-PROBLEM>`. Give `got` and `allowed`, so that the hint names the near value.
- `mob.setCheck(fn)` adds a rule on the picture. `lonim lint` calls `fn` on each held still. `fn` returns a string that says the problem, or `null`. A problem is the warning `W-LINT-COMPONENT`. For example, the balance sheet of the example kit reports columns that do not balance.
- Marks tell `lonim lint` what an object is:
  - `mob.markExempt()`: structural text, such as a title or a note. The label rules skip it.
  - `mob.markDimOk()`: translucent on purpose. The ghost and duplicate checks skip it.
  - `mob.markNode()`: a box. Arrows must not cross it, and labels must not straddle it.
  - `mob.markStrike()`: a strike line that crosses its words on purpose.

<!-- snippet: packages/example-kit/balance_sheet.ts#checkSide -->
```ts
function checkSide(side: string, where: string): void {
  if (!SIDES.includes(side)) {
    m.fail("E-KIT-SIDE", `${where}: unknown side "${side}"; use "a" (assets) or "l" (liabilities)`, {
      got: side,
      allowed: SIDES,
    });
  }
}
```

### Editorial rules

lonim checks only the structure of the chapters and the timing of their moves. A kit chooses its own style rules, and reports them in two ways:

- A rule on the text is a paragraph check. `paragraph(check)` takes one function. lonim calls it one time, when the rows are complete, with the paragraph and the chapter text, and reports the findings that it returns. `lonim check` and `lonim lint` print each finding with its `file:line:col`.
- A rule on the picture reports from a move with `s.warn(code, message, at?)`. `lonim lint` prints it.

<!-- snippet: packages/lonim/src/engine.ts#Finding,Check -->
```ts
/** One kit finding: a warning that `lonim check` and `lonim lint` print. */
export interface Finding {
  code: `W-KIT-${string}`;
  message: string;
  /** The default is the line of the paragraph. */
  at?: Location;
}

/** A kit's rules on one paragraph: lonim calls it one time, when the rows are complete. */
export type Check = (p: CheckedParagraph, chapter: CheckedChapter) => Finding[];
```

The paragraph is a `CheckedParagraph`: its place, its index, its says and its moves. The chapter is a `CheckedChapter`: its text, its number and the number of chapters. A code is of the form `W-KIT-<PROBLEM>`. The example kit wraps `paragraph` with notes about the paragraph. The check is a pure function of data, so a kit test calls `findings` with no chapter and no engine:

<!-- snippet: packages/example-kit/editorial.ts#ParagraphNotes,paragraph -->
```ts
/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** Files that support it (paths from the workspace root), or `["recap"]` for a paragraph
   * that only repeats earlier ones. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
  /** The words that may be on screen during the paragraph. */
  labels: readonly string[];
}

/** A paragraph with its notes. Each broken rule is a warning at the paragraph's line. */
export function paragraph(notes: ParagraphNotes): Row {
  return row((p, chapter) => findings(p, chapter, notes));
}
```

A chapter writes `kit.paragraph({ sources, mechanism, labels })` in place of `paragraph()`. The check of the example kit gives these warnings:

| Code | Cause |
| --- | --- |
| `W-KIT-NO-MECHANISM` | The paragraph has no mechanism. |
| `W-KIT-NO-SOURCES` | The paragraph has no sources. Give file paths, or `["recap"]`. |
| `W-KIT-LONG-LABEL` | A label has more than three words. |
| `W-KIT-LABEL-ECHO` | A label repeats three consecutive words of the narration. |
| `W-KIT-SLIDE-PATTERN` | A note uses slide words, for example "bullet", "caption" or "text appears". |
| `W-KIT-UNATTRIBUTED-DASHES` | A note draws something dashed, and no label says whose view it is. |
| `W-KIT-NO-RECAP` | The video does not end with a recap paragraph (`sources: ["recap"]`). |

## Themes

The engine draws the chrome: the title card, the chapter cards and the docked heading. The `theme` gives their colours and text sizes. The `theme` field of the workspace's `lonim` config names the module that exports it. Refer to [Getting started](./getting-started.md#configure-the-workspace).

<!-- snippet: packages/example-kit/palette.ts#theme -->
```ts
/** The chrome the engine draws (title card, chapter card, docked heading). The root
 * package.json names this package as the "theme" of the lonim config. */
export const theme: m.Theme = {
  background: BG,
  heading: INK,
  accent: EQUITY,
  docked: DIM,
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};
```

Keep one meaning for each colour in all videos. Write the meanings in the palette's doc comment.

## Where a component goes

- A picture that only one video uses stays with that video, as an ordinary module that its chapters import.
- When a second video needs it, move it to the kit, and call it as `kit.<Name>`. Recurring metaphors are kit components. Do not copy them between chapters.
- Kit files import other kit files with a relative path (`./palette.ts`).
- Kit and chapter edits need no compile step.

## Tests

Kit tests use [Vitest](https://vitest.dev). A component needs no chapter, so most tests need no setup:

<!-- snippet: packages/example-kit/recap.test.ts -->
```ts
import { expect, test } from "vitest";
import { m } from "@beff/lonim";

import { kit } from "./index.ts";

test("three panels at most", () => {
  const [a, b, c] = [
    m.Rectangle({ width: 1.0, height: 1.0 }),
    m.Rectangle({ width: 2.0, height: 1.0 }),
    m.Rectangle({ width: 1.0, height: 1.0 }),
  ];
  expect(kit.recap([a, b, c], {}).length).toBe(3);
  expect(kit.recap([a, b, c], { columns: [2, 1] }).length).toBe(3);
  expect(() => kit.recap([a, b, c, m.Rectangle({ width: 1.0, height: 1.0 })], {})).toThrow(
    expect.objectContaining({ code: "E-KIT-RECAP-TOO-MANY" }),
  );
  expect(() => kit.recap([a, b], { columns: [2, 1] })).toThrow(
    expect.objectContaining({ code: "E-KIT-RECAP-COLUMNS" }),
  );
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

To test a full chapter, call `readChapter` from `@beff/lonim`, as the CLI does. It needs no narration and no files, and it calls no move. The default is chapter 1 of 1. To draw the chapter, call `renderChapter(chapter, { theme, metaJson })` with a narration meta, for example `estimateNarration` of `@beff/lonim/text`:

<!-- snippet: packages/doc-examples/chapter.test.ts#test -->
```ts
import { expect, test } from "vitest";
import { readChapter } from "@beff/lonim";
import { theme } from "example-kit";

import chapter from "../example-videos/examples/two-columns/a-bank-in-two-columns.ts";

test("the chapter has two paragraphs and three finished moves", () => {
  const { text, diagnostics } = readChapter(chapter, { theme });
  expect(text.heading).toBe("A bank in two columns");
  expect(text.paragraphs.map((p) => p.moves.length)).toEqual([2, 1]);
  expect(text.paragraphs.flatMap((p) => p.moves).every((move) => move.done)).toBe(true);
  expect(diagnostics).toEqual([]);
});
```
