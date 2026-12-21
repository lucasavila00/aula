// The cases of the stress bench (`pnpm bench:stress`, stress.ts): chapters in the shape of real
// chapters, each made in code at a size `n` and a length `t` (the seconds of the cue of its main
// move). Each case has its sizes, its lengths, the order of growth of its memory and, for a case
// with a bound (an engine limit), the point just above the limit and the text of the limit's
// error. Refer to README.md, "The stress bench".
import { readFileSync, statSync } from "node:fs";

import type { Capabilities } from "@beff/diy";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  AulaChapter,
  AulaVideo,
  embed,
  m,
  paragraph,
  readChapter,
  renderChapter,
  resolveVideo,
  say,
  show,
  type Asset,
  type Host,
  type ResolvedVideo,
  type SayTimelineItem,
  type ThemePart,
  AulaThumbnail,
} from "@beff/aula";
import {
  fileAsset,
  stackFrames,
  type ChapterText,
  type Diagnostic,
  type Narration,
  chapterNarration,
  narrationScript,
  type RunStorageCapability,
} from "aula-engine";
import { EN } from "./test/test-inputs.ts";

type TimelineItems = ReturnType<Parameters<typeof AulaChapter>[0]["timeline"]>;
type TimelineItem = TimelineItems[number];

/** A project of a case: `timed` has the paragraphs (from 1, in each chapter) whose cue lasts
 * `t` seconds. The cue of each other paragraph has 0.3 s for each word. */
export interface Built {
  readonly project: ResolvedVideo;
  readonly timed: readonly number[];
}

/** A case: the project at size `n` and length `t` (`t` is 0 for a case with no length). */
export interface StressCase {
  readonly name: string;
  /** What it builds, for the table of the docs. */
  readonly builds: string;
  /** The sizes ×1, ×2, ×4. */
  readonly sizes: readonly [number, number, number];
  /** The lengths ×1, ×2, ×4 in seconds, for a case with a length. */
  readonly lengths?: readonly [number, number, number] | null | undefined;
  /** The order of the growth of the memory (and of the scene bytes) along n and along t. */
  readonly order: { readonly n: number; readonly t?: number | null | undefined };
  /** The most scene bytes of a chapter at each point. */
  readonly sceneBudget: number;
  /** (b) cases: the point just above the limit, and the start of the error of the limit. */
  readonly limit?:
    | {
        readonly name: string;
        readonly n: number;
        readonly t: number;
        readonly message: string;
        /** The project of the point above the limit, when it is not `build`. */
        readonly build?: ((n: number, t: number) => Built) | null | undefined;
      }
    | null
    | undefined;
  readonly build: (n: number, t: number) => Built;
}

const MIB = 1024 * 1024;

const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
  // Stress cases are drawn for the engine, not watched: several end with no picture.
  page: { slides: false },
};

/** The files of `fixtures/embed-clip`, that the `embed`s of the cases play. */
const CLIPS = fileURLToPath(new URL("../../fixtures/embed-clip/", import.meta.url));

/** The host of the cases on `engine`: V8 frames, and the files of an `embed` from
 * `fixtures/embed-clip` (the video folder of a case is this folder, which has no clips). */
export const hostOf = (capabilities: Capabilities<RunStorageCapability>): Host => ({
  frames: (made) => stackFrames(capabilities, made),
  name: (file) => file,
  exists: () => true,
  media: (file) => {
    const found = /(?:^|\/)((?:clips|samples)\/[^/]+)$/.exec(file);
    if (found?.[1] == null) return undefined;
    const at = path.join(CLIPS, found[1]);
    return { size: statSync(at).size, read: () => new Uint8Array(readFileSync(at)) };
  },
});

/** The file `name` of `fixtures/embed-clip`, as an import of it gives it. */
const clip = (name: string): Asset => fileAsset(path.join(CLIPS, name));

/** A project of the cases with `chapters`. */
const project = (chapters: ResolvedVideo["chapters"]): ResolvedVideo => ({
  ...resolveVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "stress",
      music: false,
      title: say`Stress`,
      theme,
      chapters: [],
    }),
    EN,
  ),
  _tag: "ResolvedVideo",
  chapters,
  unloaded: new Set(),
});

/** The chapters made so far: each has its own id. */
let chapters = 0;

/** A chapter of the cases. */
const chapter = (heading: SayTimelineItem, timeline: () => TimelineItems): ResolvedVideo["chapters"][number] =>
  AulaChapter({ id: `chapter-${String(++chapters)}`, heading, metaphor: "a stress case", camera: "off", timeline });

/** One chapter with `timeline`, and its paragraphs `timed` that last `t`. */
const one = (heading: SayTimelineItem, timed: readonly number[], timeline: () => TimelineItems): Built => ({
  project: project([chapter(heading, timeline)]),
  timed,
});

/** `count` short horizontal lines in a column at x `x`. */
const column = (count: number, x: number, width: number): m.Mobject[] =>
  Array.from({ length: count }, (_, i) => {
    const y = 3.4 - (6.8 * i) / Math.max(count - 1, 1);
    return m.Line([x, y], [x + width, y]).setStroke(m.WHITE, { width: 1 });
  });

/** A waveform of `count` points across the frame, with `phase`. */
const wave = (count: number, phase: number): m.Mobject => {
  const points: m.Point[] = Array.from({ length: count }, (_, i) => {
    const x = -6 + (12 * i) / Math.max(count - 1, 1);
    return [x, Math.sin(x * 3 + phase) * Math.cos(x * 0.7 + phase) * 1.5];
  });
  return m.VMobject().setPointsAsCorners(points).setStroke(m.BLUE, { width: 2 });
};

/** A text of `count` glyphs: lines of 40 letters. */
const glyphs = (count: number, letters: string): m.Mobject => {
  const text = Array.from({ length: count }, (_, i) => letters[i % letters.length] ?? "a").join("");
  const lines: string[] = [];
  for (let at = 0; at < text.length; at += 40) lines.push(text.slice(at, at + 40));
  return m.Paragraph(...lines, { fontSize: 14 }).scaleToFitHeight(Math.min(6.5, 0.2 * lines.length));
};

/** The items of one paragraph of `crates/aula-bench/src/workload.rs`: a title, a box, a text
 * morph, a shift, shapes, and all fade out, on 3 says. */
const workParagraph = (i: number): TimelineItem[] => {
  const title = m.Text(`Part ${String(i + 1)}`, { fontSize: 36 }).toEdge(m.UP, { buff: 1 });
  const box = m.Rectangle({ width: 4, height: 2 }).setStroke(m.YELLOW);
  const before = m.Text("before the change", { fontSize: 28 });
  const after = m.Text("after the change", { fontSize: 28 });
  const circle = m.Circle({ radius: 0.6 }).setFill(m.BLUE, { opacity: 0.5 }).shift([-3, -2]);
  const square = m.Square({ sideLength: 1 }).setFill(m.RED, { opacity: 0.5 }).shift([3, -2]);
  return [
    paragraph({}, {}),
    say`A title and a box come in, with a short text in the box.`,
    show`the title, the box and the text fade in``25%`((s) => {
      s.play(m.FadeIn(title), m.Create(box), m.Write(before));
    }),
    say`The text changes, and the box moves to the left.`,
    show`the text morphs and the box shifts``25%`((s) => {
      s.play(m.Transform(before, after));
      s.play(m.VGroup(box, before).animate.shift([-1, 0]));
    }),
    say`Two shapes grow, and then everything goes.`,
    show`a circle and a square grow, then all fade out``25%`((s) => {
      s.play(m.GrowFromCenter(circle), m.GrowFromCenter(square));
      s.fadeAll();
    }),
  ];
};

/** A chain of groups of depth `depth`, at `x`. */
const chain = (depth: number, x: number): m.Mobject => {
  let group = m.VGroup(m.Dot([x, -3], { radius: 0.02 }));
  for (let i = 1; i < depth; i++) {
    group = m.VGroup(group, m.Dot([x + 0.01 * (i % 100), -3 + (6 * i) / depth], { radius: 0.02 }));
  }
  return group;
};

/** A grid of `count` small dots in the frame. */
const dots = (count: number): m.Mobject[] => {
  const cols = Math.ceil(Math.sqrt((count * 12) / 6));
  const rows = Math.ceil(count / cols);
  return Array.from({ length: count }, (_, i) => {
    const x = -6 + (12 * (i % cols)) / Math.max(cols - 1, 1);
    const y = 3 - (6 * Math.floor(i / cols)) / Math.max(rows - 1, 1);
    return m.Dot([x, y], { radius: 0.015 });
  });
};

/** A curve of `count` points that `alwaysRedraw` makes again on each frame while a phase moves
 * from 0 to 5 in `t` seconds (the chapter of #885). The recording keeps one outline for each
 * frame: the point above the recording limit of `redraw`. `made` sees the phase of each redraw. */
export const redrawnWave = (count: number, made: (phase: number) => void): Built =>
  one(say`A wave that is drawn again on each frame`, [1], () => {
    const phase = m.ValueTracker(0);
    const curve = m.alwaysRedraw(() => {
      made(phase.getValue());
      return wave(count, phase.getValue());
    });
    return [
      paragraph({}, {}),
      say`The wave moves while we talk about it for a long time.`,
      show`the wave moves``100%`((s) => {
        s.add(curve);
        s.play(phase.animate({ rateFunc: m.linear }).setValue(5));
      }),
    ];
  });

export const CASES: readonly StressCase[] = [
  {
    name: "lines-to-path",
    builds:
      "A `VGroup` of n `Line`s. `ReplacementTransform` into one path of 600 points (`setPointsAsCorners`) during `t`. Then a second `Transform` of the same group into a column of n ticks. (#861, chapter 02)",
    sizes: [300, 600, 1200],
    lengths: [5.5, 11, 22],
    order: { n: 1, t: 0 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`Lines to a path`, [2, 3], () => {
        const lines = m.VGroup(...column(n, -5, 1));
        const target = wave(600, 0);
        const ticks = m.VGroup(...column(n, 4, 0.2));
        return [
          paragraph({}, {}),
          say`A column of lines comes in.`,
          show`the lines fade in``25%`((s) => s.play(m.FadeIn(lines))),
          paragraph({}, {}),
          say`The lines become one path.`,
          show`the lines morph into one path``100%`((s) => s.play(m.ReplacementTransform(lines, target))),
          paragraph({}, {}),
          say`The same lines become a column of ticks.`,
          show`the lines morph into ticks``100%`((s) => {
            s.remove(target);
            s.play(m.Transform(lines, ticks));
          }),
        ];
      }),
  },
  {
    name: "lines-to-long-path",
    builds: "300 `Line`s. `ReplacementTransform` into one path of n points (`setPointsAsCorners`).",
    sizes: [600, 1200, 2400],
    lengths: [5.5, 11, 22],
    order: { n: 1, t: 0 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`Lines to a long path`, [2], () => {
        const lines = m.VGroup(...column(300, -5, 1));
        const target = wave(n, 0);
        return [
          paragraph({}, {}),
          say`A column of lines comes in.`,
          show`the lines fade in``25%`((s) => s.play(m.FadeIn(lines))),
          paragraph({}, {}),
          say`The lines become one long path.`,
          show`the lines morph into one path``100%`((s) => s.play(m.ReplacementTransform(lines, target))),
        ];
      }),
  },
  {
    name: "group-to-group",
    builds: "2n short `Line`s. `ReplacementTransform` into n `Line`s, with `LaggedStart`. (#861: 514 to 257)",
    sizes: [250, 500, 1000],
    lengths: [3, 6, 12],
    order: { n: 1, t: 0 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`A group to a group`, [2], () => {
        const many = m.VGroup(...column(2 * n, -5, 0.5));
        const few = m.VGroup(...column(n, 3, 1));
        const label = m.Text("half as many", { fontSize: 24 }).toEdge(m.DOWN);
        return [
          paragraph({}, {}),
          say`Many short lines come in.`,
          show`the lines fade in``25%`((s) => s.play(m.FadeIn(many))),
          paragraph({}, {}),
          say`They become half as many lines.`,
          show`the lines morph into fewer lines``100%`((s) =>
            s.play(m.LaggedStart(m.ReplacementTransform(many, few), m.FadeIn(label), { lagRatio: 0.2 })),
          ),
        ];
      }),
  },
  {
    name: "bins-as-lines",
    builds:
      "n separate `Line`s (the bins of a frame) fade in, then all change their length 4 times with `animate`. (#861, chapter 08)",
    sizes: [300, 600, 1200],
    lengths: [4, 8, 16],
    order: { n: 1, t: 0 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`Bins as lines`, [2], () => {
        const bins = Array.from({ length: n }, (_, i) => {
          const x = -6 + (12 * i) / Math.max(n - 1, 1);
          return m.Line([x, -2], [x, -2 + 1 + Math.sin(i * 0.1)]).setStroke(m.GREEN, { width: 1 });
        });
        return [
          paragraph({}, {}),
          say`The bins of one frame come in.`,
          show`the bins fade in``25%`((s) => s.play(...bins.map((b) => m.FadeIn(b)))),
          paragraph({}, {}),
          say`The bins change their length four times.`,
          show`each bin changes its length four times``100%`((s) => {
            for (let k = 1; k <= 4; k++) {
              s.play(...bins.map((b, i) => b.animate.stretchToFitHeight(0.5 + 2 * Math.abs(Math.sin(i * 0.1 + k)))));
            }
          }),
        ];
      }),
  },
  {
    name: "dots-grid",
    builds:
      "A grid of n `Dot`s. `LaggedStart` of `FadeIn`, then the group moves and scales during `t`, then `FadeOut`.",
    sizes: [5000, 10000, 20000],
    lengths: [5, 10, 20],
    order: { n: 1, t: 0 },
    sceneBudget: 32 * MIB,
    limit: {
      name: "shapes in a frame",
      n: 20001,
      t: 5,
      message: "this move shows 20 001 shapes at one time; the limit is 20 000",
    },
    build: (n) =>
      one(say`A grid of dots`, [2], () => {
        const grid = dots(n);
        const group = m.VGroup(...grid);
        return [
          paragraph({}, {}),
          say`A grid of dots comes in.`,
          show`the dots fade in one after the other``25%`((s) =>
            s.play(m.LaggedStart(...grid.map((d) => m.FadeIn(d)), { lagRatio: 1 / n })),
          ),
          paragraph({}, {}),
          say`The grid moves and gets smaller.`,
          show`the grid shifts and scales``100%`((s) => s.play(group.animate.shift([0.5, -0.3]).scale(0.8))),
          paragraph({}, {}),
          say`Then the grid goes.`,
          show`the grid fades out``25%`((s) => s.play(m.FadeOut(group))),
        ];
      }),
  },
  {
    name: "axes-bars",
    builds: "`Axes` with n ticks and n labels, and a `BarChart` of n bars. The bars grow to new values 3 times.",
    sizes: [100, 200, 400],
    lengths: [3, 6, 12],
    order: { n: 1, t: 0 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`Axes and bars`, [2], () => {
        const values = (k: number): number[] =>
          Array.from({ length: n }, (_, i) => 1 + Math.abs(Math.sin(i * 0.3 + k)) * 8);
        const axes = m
          .Axes({
            xRange: [0, n, 1],
            yRange: [0, 10, 1],
            xLength: 12,
            yLength: 2.5,
            xAxisConfig: { includeNumbers: true, fontSize: 10 },
          })
          .toEdge(m.UP, { buff: 0.8 });
        const bars = (k: number): m.Mobject =>
          m.BarChart(values(k), { yRange: [0, 10, 2], xLength: 12, yLength: 2.5 }).toEdge(m.DOWN);
        const chart = bars(0);
        return [
          paragraph({}, {}),
          say`The axes and the bars come in.`,
          show`the axes and the chart fade in``25%`((s) => s.play(m.FadeIn(axes), m.FadeIn(chart))),
          paragraph({}, {}),
          say`The bars grow to new values three times.`,
          show`the bars change three times``100%`((s) => {
            for (let k = 1; k <= 3; k++) s.play(m.Transform(chart, bars(k)));
          }),
        ];
      }),
  },
  {
    name: "waveform",
    builds:
      "One path of n points (`setPointsAsCorners`). `Create` during `t`. `Transform` into a second waveform of n points. A `Dot` does `MoveAlongPath`.",
    sizes: [25000, 50000, 100000],
    lengths: [5, 10, 20],
    order: { n: 1, t: 0 },
    sceneBudget: 32 * MIB,
    limit: {
      name: "curves of an object",
      n: 100002,
      t: 5,
      message: "this VMobject has 100 001 curves; the limit is 100 000",
    },
    build: (n) =>
      one(say`A waveform`, [1], () => {
        const first = wave(n, 0);
        const second = wave(n, 1.5);
        const dot = m.Dot([-6, 0], { color: m.YELLOW });
        return [
          paragraph({}, {}),
          say`The waveform is drawn from left to right.`,
          show`the waveform is drawn``100%`((s) => s.play(m.Create(first))),
          paragraph({}, {}),
          say`It changes into a second waveform.`,
          show`the waveform morphs``25%`((s) => s.play(m.Transform(first, second))),
          paragraph({}, {}),
          say`A dot runs along it.`,
          show`a dot moves along the waveform``25%`((s) => s.play(m.MoveAlongPath(dot, first))),
        ];
      }),
  },
  {
    name: "text-to-text",
    builds:
      "A text of n glyphs (a `Paragraph` of lines of 40). `Write`, then `Transform` into another text of n glyphs, then `TransformMatchingShapes` back.",
    sizes: [500, 1000, 2000],
    lengths: [2, 4, 8],
    order: { n: 1, t: 0 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`A text to a text`, [1, 2, 3], () => {
        const first = glyphs(n, "thequickbrownfoxjumpsoverthelazydog");
        const second = glyphs(n, "packmyboxwithfivedozenliquorjugs");
        const back = glyphs(n, "thequickbrownfoxjumpsoverthelazydog");
        return [
          paragraph({}, {}),
          say`The text is written.`,
          show`the text is written``100%`((s) => s.play(m.Write(first))),
          paragraph({}, {}),
          say`It becomes another text.`,
          show`the text morphs into another text``100%`((s) => s.play(m.Transform(first, second))),
          paragraph({}, {}),
          say`The letters move back.`,
          show`the letters move back into the first text``100%`((s) => s.play(m.TransformMatchingShapes(first, back))),
        ];
      }),
  },
  {
    name: "long-text",
    builds:
      "A text of n words (one `Text` for each word, in lines of 20). `Write`, then the colour of one word changes at each spoken word.",
    sizes: [250, 500, 1000],
    order: { n: 1 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`A long text`, [], () => {
        const words = Array.from({ length: n }, (_, i) =>
          m.Text(["one", "two", "three", "four"][i % 4] ?? "one", { fontSize: 14 }),
        );
        const text = m
          .VGroup(...words)
          .arrangeInGrid({ cols: 20, buff: [0.15, 0.1] })
          .scaleToFitHeight(Math.min(6, 0.15 * Math.ceil(n / 20)));
        const items: TimelineItem[] = [
          paragraph({}, {}),
          say`A long text is written.`,
          show`the text is written``25%`((s) => s.play(m.Write(text))),
        ];
        words.forEach((word, i) => {
          if (i % 20 === 0) items.push(paragraph({}, {}));
          items.push(
            say`Next.`,
            show`the next word turns yellow``25%`((s) => s.play(word.animate.setColor(m.YELLOW))),
          );
        });
        return items;
      }),
  },
  {
    name: "big-table",
    builds:
      "A `Table` of n rows and 8 columns (text, and `MathTex` in one column). The rows come in with `LaggedStart`. A frame moves from row to row.",
    sizes: [25, 50, 100],
    order: { n: 1 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`A big table`, [], () => {
        const cells = Array.from({ length: n }, (_row, r) =>
          Array.from({ length: 8 }, (_cell, c) =>
            c === 7 ? m.MathTex(`x_{${String(r)}}^2`) : m.Text(`r${String(r)} c${String(c)}`, { fontSize: 20 }),
          ),
        );
        const table = m.MobjectTable(cells, { includeOuterLines: true }).scaleToFitHeight(6.5);
        const rows = table.getRows();
        const frame = m.SurroundingRectangle(rows[0] ?? table, { color: m.YELLOW });
        const out: TimelineItem[] = [
          paragraph({}, {}),
          say`The rows of the table come in.`,
          show`the rows fade in one after the other``25%`((s) => {
            s.play(m.LaggedStart(...[...rows].map((row) => m.FadeIn(row)), { lagRatio: 0.1 }));
            s.play(m.Create(frame));
          }),
        ];
        for (let r = 1; r < n; r++) {
          if (r % 10 === 1) out.push(paragraph({}, {}));
          const row = rows[r] ?? table;
          out.push(
            say`Next row.`,
            show`the frame moves to the next row``25%`((s) => s.play(frame.animate.moveTo(row.getCenter()))),
          );
        }
        return out;
      }),
  },
  {
    name: "redraw",
    builds:
      "n `Line`s made with `alwaysRedraw`, between n `Dot`s. Each dot has an updater that follows the dot before it. A `ValueTracker` moves the first dot during `t`.",
    sizes: [50, 100, 200],
    lengths: [4, 8, 16],
    order: { n: 1, t: 1 },
    sceneBudget: 64 * MIB,
    limit: {
      name: "recording size",
      n: 25000,
      t: 20,
      message: "the recording of this chapter is over 1 GiB",
      build: (n) => redrawnWave(n, () => undefined),
    },
    build: (n) =>
      one(say`Lines that follow dots`, [2], () => {
        const x = m.ValueTracker(-5);
        const chainOfDots = Array.from({ length: n + 1 }, () => m.Dot([0, 0], { radius: 0.03 }));
        chainOfDots.forEach((dot, i) => {
          const before = chainOfDots[i - 1];
          dot.addUpdater((d) =>
            before == null
              ? d.moveTo([x.getValue(), 0])
              : d.moveTo(m.add(before.getCenter(), [10 / n, Math.sin(i * 0.3) * 0.05])),
          );
        });
        const lines = chainOfDots.slice(1).map((dot, i) => {
          const before = chainOfDots[i] ?? dot;
          return m.alwaysRedraw(() => m.Line(before.getCenter(), dot.getCenter()).setStroke(m.WHITE, { width: 1 }));
        });
        return [
          paragraph({}, {}),
          say`A chain of dots and lines comes in.`,
          show`the dots and the lines fade in``25%`((s) =>
            s.play(...chainOfDots.map((d) => m.FadeIn(d)), ...lines.map((l) => m.FadeIn(l))),
          ),
          paragraph({}, {}),
          say`The first dot moves, and the others follow it.`,
          show`the chain moves to the right``100%`((s) => s.play(x.animate.setValue(-4))),
        ];
      }),
  },
  {
    name: "nested-groups",
    builds:
      "A chain of groups of depth n (`g = new VGroup(g, dot)` in a loop). `FadeIn`, a shift, a copy, a `Transform` into a second chain of the same depth, `FadeOut`.",
    sizes: [125, 250, 500],
    order: { n: 1 },
    sceneBudget: 32 * MIB,
    limit: {
      name: "group depth",
      n: 501,
      t: 0,
      message: "this VGroup is nested 501 levels deep; the limit is 500",
    },
    build: (n) =>
      one(say`Nested groups`, [], () => {
        const first = chain(n, -4);
        const second = chain(n, 3);
        return [
          paragraph({}, {}),
          say`A chain of groups comes in.`,
          show`the chain fades in``25%`((s) => s.play(m.FadeIn(first))),
          paragraph({}, {}),
          say`It moves, and a copy of it stays.`,
          show`the chain shifts and leaves a copy``25%`((s) => {
            s.play(first.animate.shift([1, 0]));
            s.add(first.copy().shift([0, 0.5]));
          }),
          paragraph({}, {}),
          say`It becomes a second chain, and then it goes.`,
          show`the chain morphs into a second chain and fades out``25%`((s) => {
            s.play(m.Transform(first, second));
            s.play(m.FadeOut(first));
          }),
        ];
      }),
  },
  {
    name: "nested-animations",
    builds: "`Succession` in `AnimationGroup` in `Succession`, to depth n, with one `FadeIn` at each level.",
    sizes: [25, 50, 100],
    order: { n: 1 },
    sceneBudget: 32 * MIB,
    limit: {
      name: "animation depth",
      n: 101,
      t: 0,
      message: "these animations are nested 101 levels deep; the limit is 100",
    },
    build: (n) =>
      one(say`Nested animations`, [], () => {
        const all = dots(n);
        return [
          paragraph({}, {}),
          say`The dots come in, one level at a time.`,
          show`the dots fade in``25%`((s) => {
            let animation: m.Animation = m.FadeIn(all[0] ?? m.Dot());
            for (let i = 1; i < n; i++) {
              const next = m.FadeIn(all[i] ?? m.Dot());
              animation = i % 2 === 1 ? m.Succession(animation, next) : m.AnimationGroup(animation, next);
            }
            s.play(animation);
          }),
        ];
      }),
  },
  {
    name: "long-chapter",
    builds:
      "One chapter of n paragraphs. Each has 3 `say`s and the moves of the paragraph of `crates/aula-bench/src/workload.rs`: a title, a box, a text morph, a shift, shapes, and all fade out.",
    sizes: [25, 50, 100],
    order: { n: 1 },
    sceneBudget: 32 * MIB,
    build: (n) => one(say`A long chapter`, [], () => Array.from({ length: n }, (_, i) => workParagraph(i)).flat()),
  },
  {
    name: "many-cues",
    builds: "One chapter of n paragraphs, each with one short `say` and one small `show`.",
    sizes: [200, 400, 800],
    order: { n: 1 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`Many cues`, [], () => {
        const square = m.Square({ sideLength: 1 });
        return Array.from({ length: n }, (_, i): TimelineItem[] => [
          paragraph({}, {}),
          say`A short line.`,
          show`the square moves a little``25%`((s) =>
            i === 0 ? s.play(m.FadeIn(square)) : s.play(square.animate.shift([i % 2 === 0 ? 0.1 : -0.1, 0])),
          ),
        ]).flat();
      }),
  },
  {
    name: "many-chapters",
    builds:
      "A project of n chapters of 4 paragraphs. One process renders them all, as `aula export` and `aula web` do.",
    sizes: [10, 20, 40],
    order: { n: 0 },
    sceneBudget: 32 * MIB,
    build: (n) => ({
      project: project(
        Array.from({ length: n }, () =>
          chapter(say`A chapter`, () => Array.from({ length: 4 }, (_row, i) => workParagraph(i)).flat()),
        ),
      ),
      timed: [],
    }),
  },
  {
    name: "embeds",
    builds: "n `embed` items between `say`s, with the files of `fixtures/embed-clip`, over 20 objects that stay.",
    sizes: [10, 20, 40],
    order: { n: 1 },
    sceneBudget: 32 * MIB,
    build: (n) =>
      one(say`Clips`, [], () => {
        const shapes = Array.from({ length: 20 }, (_, i) =>
          m.Square({ sideLength: 0.5 }).shift([-5 + (i % 10), i < 10 ? 1 : -1]),
        );
        const items: TimelineItem[] = [
          paragraph({}, {}),
          say`Twenty squares come in.`,
          show`the squares fade in``25%`((s) => s.play(...shapes.map((q) => m.FadeIn(q)))),
        ];
        for (let i = 0; i < n; i++) {
          const shape = shapes[i % shapes.length] ?? m.Square();
          items.push(
            paragraph({}, {}),
            say`Here is a clip.`,
            i % 2 === 0
              ? embed`a test pattern with a tone`(clip("clips/demo.mp4"))
              : embed`a tone over a picture`(clip("samples/tone.wav"), { image: clip("samples/tone.png") }),
            say`Then one square turns.`,
            show`one square turns``25%`((s) => s.play(m.Rotate(shape, Math.PI / 4))),
          );
        }
        return items;
      }),
  },
];

/** The point `baseline`: one chapter with one `say` and no object. Its engine memory is
 * subtracted from the engine memory of each point. */
export const baseline = (): Built =>
  one(say`Baseline`, [], () => [paragraph({}, {}), say`Nothing moves.`, show`nothing changes``25%`(() => undefined)]);

/** The case named `name`. */
export const caseNamed = (name: string): StressCase | undefined | null => CASES.find((c) => c.name === name);

/** The narration of chapter `text` of `built`: the cue of each paragraph of `built.timed` lasts
 * `t` seconds (when `t` is above 0), each other cue 0.3 s for each word. The words are spread
 * evenly over their cue. No narrator runs. */
function narrate(
  capabilities: Capabilities<RunStorageCapability>,
  built: Built,
  text: ChapterText,
  t: number,
): Narration {
  const cues = narrationScript(capabilities, built.project, [text])[1] ?? [];
  const spoken = cues.map((cue, i) => {
    const seconds = t > 0 && built.timed.includes(i) ? t : Math.max(cue.words.length * 0.3, 0.6);
    const step = seconds / Math.max(cue.words.length, 1);
    return {
      samples: Math.round(seconds * 1000),
      words: Uint32Array.from(cue.words, (_, k) => Math.round(k * step * 1000)),
    };
  });
  return chapterNarration(capabilities, cues, spoken, 1000);
}

/** The first error of `all`. */
const firstError = (all: readonly Diagnostic[]): Diagnostic | undefined | null =>
  all.find((d) => d.severity === "error");

/** The drawing of all chapters of a point. */
export interface Drawn {
  /** The first error, when a chapter did not read or draw. */
  readonly error?: Diagnostic | undefined | null;
  /** The scene bytes of each chapter that was drawn. */
  readonly scenes: readonly number[];
  /** The seconds of `renderChapter`, all chapters. */
  readonly seconds: number;
}

/** Reads and draws each chapter of `built` at length `t` on `engine`, as `aula preview` does:
 * `readChapter`, then `renderChapter` on the narration, inside an aula run. `scene` gets the scene
 * of each chapter (the stills of the bench). It stops at the first error. `now` is the clock in
 * milliseconds. */
export function draw(
  capabilities: Capabilities<RunStorageCapability>,
  built: Built,
  t: number,
  now: () => number,
  scene: (bytes: Uint8Array) => void,
): Drawn {
  const host = hostOf(capabilities);
  const scenes: number[] = [];
  let seconds = 0;
  for (let index = 1; index <= built.project.chapters.length; index++) {
    const read = readChapter(built.project, index, { host });
    if (read.value == null || !read.ok) return { error: firstError(read.diagnostics), scenes, seconds };
    const narration = narrate(capabilities, built, read.value, t);
    const start = now();
    const run = renderChapter(built.project, index, { voice: "aula/george", narration, host });
    seconds += (now() - start) / 1000;
    if (run.value == null || !run.ok) return { error: firstError(run.diagnostics), scenes, seconds };
    scenes.push(run.value.scene.length);
    scene(run.value.scene);
  }
  return { scenes, seconds };
}
