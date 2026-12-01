# Kits

A kit is a userspace package of components, a palette and a `theme`. aula ships no kit: each repository writes its own. [`example-kit`](../../packages/example-kit) is the reference. It has only what the example projects need.

A kit imports `m` from `@beff/aula`, as a chapter does. It exports one namespace object, as `example-kit` exports `kit`:

```ts
// The example kit: one namespace object, `kit`, like `m` of @beff/aula. A chapter writes
// `import { kit } from "example-kit"` and `kit.BalanceSheet(...)`.
export * as kit from "./kit.ts";
// A project gives `theme` to defineProject({ theme }).
export { theme } from "./palette.ts";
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

aula checks only the structure of the chapters and the timing of their moves. A kit chooses its own style rules, and reports them in two ways:

- A rule on the text is a paragraph check. `paragraph(notes, check)` takes the notes of the paragraph (plain data that `aula timeline` prints) and one function. aula calls it one time, when the rows are complete, with the paragraph and the chapter text, and reports the findings that it returns. `aula check` prints each finding with its `file:line:col`.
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

The paragraph is a `CheckedParagraph`: its place, its index, its notes, its says, its moves and its `screen`. `screen.instants` are the instants of the paragraph, one for each animation that changes the screen. An instant has `texts`, the texts on screen at the end of the animation (`m.Text`, not `m.Code` or `m.MathTex`), one for each text object, and `dashed`, the dashed shapes on screen (`m.DashedVMobject`, `m.DashedLine`). Each has `id`, the same for the same object in every instant, `place`, the line of the call that first showed it, and `low` and `high`, the corners of its bounds at that instant. The moves run only when the chapter is drawn, so when it is only read, there are no instants. The chapter is a `CheckedChapter`: its text, its number and the number of chapters. A finding is a message that says the fix.

### The paragraph of the method

The framework package `@beff/aula-method` has one set of editorial rules, with the steps of [its skill](../../packages/aula-method/SKILL.md) and [its rules](../../packages/aula-method/RULES.md). Its `paragraph` is a tag: its text is the mechanism, and it takes the other notes of the paragraph:

```ts
/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it, in the form that the project gives them (for example, paths
   * from the repository root), or `["recap"]` for a paragraph that only repeats earlier ones. */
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
- A note uses slide words, for example "bullet", "caption" or "text appears".
- A text on screen has more than three words, or repeats three words of the narration.
- A dashed shape has no attribution text near it, for example "Smith's view".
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

A chapter of the bank project writes ``paragraph`mechanism`({ sources })`` with this `paragraph`. The check is a pure function of data, so a test reads a chapter with `readChapter` and no narration.

### Check the sources

A chapter check cannot read files. `missingSources` of `@beff/aula-method` checks that each path in a paragraph's `sources` is a file under a root folder, such as the repository root. It reads each chapter of each project with `readChapter`, so no move runs, and reads the `sources` note of each paragraph. A source is a path when it has no space and no `://`, and it has a `/` or a `.`. So `recap`, URLs and free text are not checked. A path is relative to the root folder. The function returns one message for each missing path, at the line of the paragraph:

```text
projects/bank/the-court.ts:56: "notes/court.md": this path is not a file: correct the path or add the file
```

A repository runs it from its `check` script with a short script. It imports each project module and gives the projects to `missingSources`. This repository runs [check-sources.ts](../../packages/dev-scripts/check-sources.ts) from `pnpm test`:

```ts
const root = path.dirname(import.meta.dirname);
const projects: ProjectDefinition[] = [];
for (const name of readdirSync(path.join(root, "projects")).toSorted()) {
  const file = path.join(root, "projects", name, "index.ts");
  if (!existsSync(file)) continue;
  const module: unknown = await import(pathToFileURL(file).href);
  const project: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (!isProjectDefinition(project)) throw new Error(`the default export of ${file} is not made by defineProject`);
  projects.push(project);
}
const missing = missingSources(projects, { root, exists: (file) => existsSync(path.join(root, file)) });
for (const message of missing) console.error(message);
process.exitCode = missing.length > 0 ? 1 : 0;
```

## Themes

The engine draws the chrome: the title card, the chapter cards and the docked heading. The `theme` gives their colours and text sizes. A kit exports it, and each project gives it to `defineProject({ theme })`. Refer to [Getting started](./getting-started.md#make-a-first-project).

```ts
/** The chrome the engine draws (title card, chapter card, docked heading). A project gives it to
 * `defineProject({ theme })`. */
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

Keep one meaning for each colour in all projects. Write the meanings in the palette's doc comment.

## Where a component goes

- A picture that only one project uses stays with that project, as an ordinary module that its chapters import.
- When a second project needs it, move it to the kit, and call it as `kit.<Name>`. Recurring metaphors are kit components. Do not copy them between chapters.
- Kit files import other kit files with a relative path (`./palette.ts`).
- Kit and chapter edits need no compile step.

## Tests

Kit tests use [Vitest](https://vitest.dev). A component needs no chapter, so most tests need no setup:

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

To test a full chapter, call `readChapter(project, number)` from `@beff/aula`, as the CLI does. It needs no narration and no files, and it calls no move. It gives `{ ok, diagnostics, value }`: `value` is the chapter's text. To draw the chapter, call `renderChapter(project, number, { narration })` with the narration of that chapter, for example its estimate: `estimateNarration(narrationScript(project.title, texts)[number])` of `@beff/aula/text`:

```ts
import { expect, test } from "vitest";
import { readChapter } from "@beff/aula";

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
```
