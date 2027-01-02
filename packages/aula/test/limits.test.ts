// The hard limits of the engine (#867): a scene one step over a limit gets the error of the
// limit at the author's call, with its fix, and not a wasm trap. A scene at the limit draws.
import { expect, test } from "vitest";

import { AulaChapter, m, paragraph, say, show } from "../src/index.ts";
import { readChapter, renderChapter, videoRun } from "../src/commands.ts";
import type { TimelineItem } from "../src/index.ts";
import { stackHost, videoText } from "aula-engine";
import { resolvedVideo, textOf, theme } from "./test-inputs.ts";
import { chapterNarration, narrationScript, pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** The line of this file that calls `here`. */
function here(): number {
  const frame = new Error().stack?.split("\n").find((l, i) => i > 1 && l.includes("limits.test.ts"));
  return Number(frame?.match(/:(\d+):\d+\)?$/)?.[1]);
}

/** The first error of a one-chapter project with `timeline`, read and drawn as `aula preview` does,
 * on a narration where each cue lasts `seconds`: its message, its fix and its line in this
 * file. Undefined when the chapter draws. */
async function firstError(timeline: () => TimelineItem[], seconds: number) {
  const project = await resolvedVideo({
    title: "Limits",
    theme,
    chapters: [AulaChapter({ id: "limits", heading: say`Limits`, metaphor: "a wall", ambientMotion: "off", timeline })],
  });
  const read = readChapter(project, 1, {});
  const errors = read.diagnostics.filter((d) => d.severity === "error");
  if (read.value == null || errors.length > 0) return described(errors[0]);
  const cues = narrationScript("en", videoText(project, [textOf(project, 0), read.value], stackHost(tested)))[1] ?? [];
  const spoken = cues.map((cue) => ({
    samples: seconds * 1000,
    words: Array.from(cue.words, (_, i) => Math.round((i * seconds * 1000) / Math.max(cue.words.length, 1))),
  }));
  const run = renderChapter(project, 1, {
    narration: chapterNarration(cues, spoken, 1000),
  });
  return described(run.diagnostics.find((d) => d.severity === "error"));
}

const described = (
  d:
    | {
        message: string;
        hint?: string | null | undefined;
        location?: { file: string; line: number } | null | undefined;
      }
    | undefined
    | null,
) =>
  d == null
    ? undefined
    : { message: d.message, hint: d.hint, line: d.location?.file.endsWith("limits.test.ts") ? d.location.line : -1 };

/** One paragraph whose move runs `move`. */
const moving = (move: (s: m.Scene) => void): TimelineItem[] => [
  paragraph({}, {}),
  say`It moves.`,
  show`it moves``100%`(move),
];

/** A chain of `levels` groups: each group holds the group before it and a dot. */
function chain(levels: number): m.Mobject {
  let group = m.VGroup(m.Dot());
  for (let i = 1; i < levels; i++) group = m.VGroup(group, m.Dot());
  return group;
}

const GROUP_FIX =
  "add the objects to one group as a flat list; do not put the group in a new group at each step of a loop";

test("a group nested 500 levels deep draws, and one more level is an error at the call", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await firstError(() => moving((s) => s.play(m.FadeIn(chain(500)))), 1)).toBeUndefined();
  let line = 0;
  const made = await firstError(() => {
    const deep = chain(500);
    line = here() + 1;
    const deeper = m.VGroup(deep, m.Dot());
    return moving((s) => s.play(m.FadeIn(deeper)));
  }, 1);
  expect(made).toEqual({
    message: "this VGroup is nested 501 levels deep; the limit is 500",
    hint: GROUP_FIX,
    line,
  });
  const added = await firstError(() => {
    const outer = m.VGroup();
    line = here() + 1;
    outer.add(chain(500));
    return moving((s) => s.play(m.FadeIn(outer)));
  }, 1);
  expect(added).toEqual({
    message: "this VGroup is nested 501 levels deep; the limit is 500",
    hint: GROUP_FIX,
    line,
  });
});

/** `levels` empty groups, each in the group before it: the outermost and the innermost. */
function shell(levels: number): [outer: m.Mobject, inner: m.Mobject] {
  const outer = m.VGroup();
  let inner = outer;
  for (let i = 1; i < levels; i++) {
    const next = m.VGroup();
    inner.add(next);
    inner = next;
  }
  return [outer, inner];
}

test("a group nested too deep from the inside is an error at the call, and what is taken out does not count", async () => {
  await using _run = await videoRun(await pageEngine());
  const DEEP = "this VGroup is nested 501 levels deep; the limit is 500";
  const [outer, inner] = shell(500);
  inner.add(m.Dot());
  const more = m.VGroup(m.Dot());
  expect(() => inner.add(more)).toThrow(DEEP);
  // The refused object is in no group.
  expect([inner.length, outer.getFamily().length]).toEqual([1, 501]);
  expect(() => outer.addToBack(chain(500))).toThrow(DEEP);

  expect(() => inner.become(chain(2))).toThrow("levels deep; the limit is 500");

  const [start, end] = shell(300);
  const long = chain(200);
  end.add(long);
  end.remove(long);
  expect(m.VGroup(start).getFamily().length).toBe(301);
});

test("a group in itself is an error at the call, and the group stays as it was", async () => {
  await using _run = await videoRun(await pageEngine());
  let line = 0;
  const added = await firstError(() => {
    const group = m.VGroup(m.Dot());
    line = here() + 1;
    group.add(group);
    return moving((s) => s.play(m.FadeIn(group)));
  }, 1);
  expect(added).toEqual({ message: "this VGroup cannot be added to itself", hint: "add a copy: `a.copy()`", line });

  const [outer, inner] = shell(4);
  const LONG = "this VGroup is inside the VGroup that you add to it";
  expect(() => inner.add(outer)).toThrow(LONG);
  expect(() => inner.insert(0, outer)).toThrow(LONG);
  expect(() => inner.addToBack(m.Dot(), outer)).toThrow(LONG);
  expect([inner.length, outer.getFamily().length]).toEqual([0, 4]);
  inner.add(outer.copy());
  expect(outer.getFamily().length).toBe(8);
});

test("an object is in a group one time, at its last place", async () => {
  await using _run = await videoRun(await pageEngine());
  const [a, b] = [m.Dot(), m.Dot()];
  const group = m.VGroup(a, b, a);
  expect([group.length, group[0] === b, group[1] === a]).toEqual([2, true, true]);
  group.add(b);
  expect([group.length, group[1] === b]).toEqual([2, true]);
});

test("a redraw that puts its group in itself on each step is an error of the play", async () => {
  await using _run = await videoRun(await pageEngine());
  const error = await firstError(
    () =>
      moving((s) => {
        const [outer, inner] = shell(240);
        inner.add(
          m.Dot(),
          m.alwaysRedraw(() => m.VGroup(outer)),
        );
        s.add(outer);
        s.wait(0.2);
      }),
    1,
  );
  expect(error?.message).toMatch(/^this VGroup is nested \d+ levels deep; the limit is 500$/);
  expect(error?.line).toBeGreaterThan(0);
});

/** Animations nested `levels` deep: a `Succession` in an `AnimationGroup` in a `Succession`,
 * with one `FadeIn` at each level. */
function nested(levels: number): m.Animation {
  let animation: m.Animation = m.FadeIn(m.Dot());
  for (let i = 1; i < levels; i++) {
    const next = m.FadeIn(m.Dot());
    animation = i % 2 === 1 ? m.Succession(animation, next) : m.AnimationGroup(animation, next);
  }
  return animation;
}

test("animations nested 100 levels deep play, and one more level is an error at the call", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await firstError(() => moving((s) => s.play(nested(100))), 1)).toBeUndefined();
  let line = 0;
  const found = await firstError(
    () =>
      moving((s) => {
        const deep = nested(100);
        line = here() + 1;
        s.play(m.Succession(deep, m.FadeIn(m.Dot())));
      }),
    1,
  );
  expect(found).toEqual({
    message: "these animations are nested 101 levels deep; the limit is 100",
    hint: "give the animations to one Succession or one AnimationGroup as a flat list",
    line,
  });
});

/** `count` points on a straight line across the frame. */
const points = (count: number): m.Point[] => Array.from({ length: count }, (_, i) => [-6 + (12 * i) / count, 0]);

test("a path of 100,000 curves draws, and one more curve is an error at the call", { timeout: 10_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await firstError(() => moving((s) => s.add(m.VMobject().setPointsAsCorners(points(100_001)))), 1),
  ).toBeUndefined();
  let line = 0;
  const found = await firstError(() => {
    line = here() + 1;
    const wave = m.VMobject().setPointsAsCorners(points(100_002));
    return moving((s) => s.add(wave));
  }, 1);
  expect(found).toEqual({
    message: "this VMobject has 100,001 curves; the limit is 100,000",
    hint: "draw fewer points: the frame is 854 pixels wide, and more points than pixels do not show",
    line,
  });
});

/** `count` small dots in a grid. */
const grid = (count: number): m.Mobject[] =>
  Array.from({ length: count }, (_, i) =>
    m.Dot([-6 + 0.06 * (i % 200), 3 - 0.06 * Math.floor(i / 200)], { radius: 0.01 }),
  );

test(
  "a move that shows 20,000 shapes draws, and one more shape is an error at the play",
  { timeout: 10_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    expect(await firstError(() => moving((s) => s.play(m.FadeIn(m.VGroup(...grid(20_000))))), 1)).toBeUndefined();
    let line = 0;
    const found = await firstError(
      () =>
        moving((s) => {
          const dots = m.VGroup(...grid(20_001));
          line = here() + 1;
          s.play(m.FadeIn(dots));
        }),
      1,
    );
    expect(found).toEqual({
      message: "this move shows 20,001 shapes at one time; the limit is 20,000",
      hint: "draw many small marks as one object: one path (m.VMobject().setPointsAsCorners(points)), or one path with many parts",
      line,
    });
  },
);

test("a count or a step that gives too much, or nothing, is an error before the engine makes the curves", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes();
  const curve = axes.plot((x) => x);
  const line = m.Line([0, 0], [1, 0]);
  const over = "must be a whole number up to 100,000; got the number 100001";
  const wrong: [make: () => unknown, message: string][] = [
    [() => m.Arc({ numComponents: -1 }), "Arc: numComponents must be a whole number >= 2; got the number -1"],
    [() => m.Arc({ numComponents: 2.5 }), "Arc: numComponents must be a whole number >= 2; got the number 2.5"],
    [() => m.Arc({ numComponents: NaN }), "Arc: numComponents must be a finite number; got the number NaN"],
    [() => m.Arc({ numComponents: Infinity }), "Arc: numComponents must be a finite number; got the number Infinity"],
    [() => m.Arc({ numComponents: 100_001 }), `Arc: numComponents ${over}`],
    [() => m.ArcBetweenPoints([0, 0], [1, 0], { numComponents: 100_001 }), `ArcBetweenPoints: numComponents ${over}`],
    [() => m.RegularPolygon(-1), "RegularPolygon: n must be a whole number >= 3; got the number -1"],
    [() => m.RegularPolygon(2.5), "RegularPolygon: n must be a whole number >= 3; got the number 2.5"],
    [() => m.RegularPolygon(100_001), `RegularPolygon: n ${over}`],
    [() => m.RegularPolygram(-1), "RegularPolygram: numVertices must be a whole number >= 1; got the number -1"],
    [() => m.Star(100_001), `Star: n ${over}`],
    [() => m.Star(60_000), "this Star has 120,000 curves; the limit is 100,000"],
    [() => m.DashedVMobject(m.Circle(), { numDashes: 100_001 }), `DashedVMobject: numDashes ${over}`],
    [
      () => m.DashedLine([0, 0], [1, 0], { dashLength: 1e-7 }),
      "DashedLine: the number of dashes (length / dashLength * dashedRatio) must be a whole number up to 100,000; got the number 5000000",
    ],
    [
      () => m.Square().roundCorners({ componentsPerRoundedCorner: 50_000 }),
      "this Square has 200,000 curves; the limit is 100,000",
    ],
    [
      // 65,536 * 65,536 is 0 in 32 bits.
      () => m.RegularPolygon(65_536).roundCorners({ componentsPerRoundedCorner: 65_536 }),
      "this RegularPolygon has 4,294,967,295 curves; the limit is 100,000",
    ],
    [() => m.Square().insertNCurves(-1), "insertNCurves: n must be a whole number >= 0; got the number -1"],
    [
      () => m.VGroup(m.Dot()).addNMoreSubmobjects(-1),
      "Mobject.addNMoreSubmobjects: n must be a whole number >= 0; got the number -1",
    ],
    [() => m.Flash([0, 0], { numLines: -1 }), "Flash: numLines must be a whole number >= 0; got the number -1"],
    [() => m.Blink(m.Dot(), { blinks: 100_001 }), `Blink: blinks ${over}`],
    [() => m.Square().getPieces(2.5), "Mobject.getPieces: nPieces must be a whole number >= 0; got the number 2.5"],
    [() => m.Text("a", { tabWidth: -1 }), "Text: tabWidth must be a whole number >= 0; got the number -1"],
    [
      () => axes.getVerticalLinesToGraph(curve, { numLines: 2.5 }),
      "getVerticalLinesToGraph: numLines must be a whole number >= 0; got the number 2.5",
    ],
    [() => axes.plotImplicitCurve((x) => x, { maxQuads: 100_001 }), `ImplicitFunction: maxQuads ${over}`],
    [
      () => m.StreamLines(() => [1, 1], { dt: 1e-9 }),
      "StreamLines: virtualTime has a step of 1e-9, which gives 3,000,000,001 values; the limit is 100,000",
    ],
    [
      () => m.Rectangle({ gridXstep: 1e-6 }),
      "Rectangle: gridXstep has a step of 0.000001, which gives 4,000,000 values; the limit is 100,000",
    ],
    [
      () => m.NumberLine({ xRange: [2, 3, 1e-6], includeTip: true }),
      "NumberLine: xRange has a step of 0.000001, which gives 1,000,000 values; the limit is 100,000",
    ],
    [() => axes.plot((x) => x, { xRange: [0, 1, 0] }), "plot: xRange must have a step > 0; got the number 0"],
    [
      () => axes.getRiemannRectangles(curve, { dx: 0 }),
      "getRiemannRectangles: xRange (in steps of dx) must have a step > 0; got the number 0",
    ],
    [
      () => m.PointCloudDot({ density: 1000 }),
      "PointCloudDot: radius (in steps of 1 / density) has a step of 0.001, which gives 12,571,640 values; the limit is 100,000",
    ],
    [
      () => m.ParametricFunction((t) => [t, t], { tRange: [0, 1, -1] }),
      "ParametricFunction: tRange must have a step > 0; got the number -1",
    ],
    [
      () => m.FunctionGraph((x) => x, { xRange: [0, 1, 1e-9] }),
      "FunctionGraph: xRange has a step of 1e-9, which gives 1,000,000,000 values; the limit is 100,000",
    ],
  ];
  for (const [make, message] of wrong) expect(make).toThrow(expect.objectContaining({ message }));
  expect(m.RegularPolygon(100_000).getNumCurves()).toBe(100_000);
  expect(() => m.Blink(m.Dot(), { blinks: 100_000 })).not.toThrow();
  expect(line.insertNCurves(0).getNumCurves()).toBe(1);
});

test("counts that multiply have one limit for their product", async () => {
  await using _run = await videoRun(await pageEngine());
  const cells = m.VGroup(m.Dot());
  const vertices = Array.from({ length: 101 }, (_, i) => i);
  const spring = (iterations: number) => () =>
    m.Graph(vertices, [], { layout: "spring", layoutConfig: { iterations } });
  const swirl = ([x, y]: m.Point): m.Point => [-y, x];
  const wrong: [make: () => unknown, message: string][] = [
    [
      () => cells.arrangeInGrid({ rows: 2 ** 30 }),
      "Mobject.arrangeInGrid: rows must be a whole number up to 100,000; got the number 1073741824",
    ],
    [
      () => cells.arrangeInGrid({ rows: NaN }),
      "Mobject.arrangeInGrid: rows must be a finite number; got the number NaN",
    ],
    [
      () => cells.arrangeInGrid({ rows: 2.5 }),
      "Mobject.arrangeInGrid: rows must be a whole number >= 0; got the number 2.5",
    ],
    [
      () => cells.arrangeInGrid({ cols: -1 }),
      "Mobject.arrangeInGrid: cols must be a whole number >= 0; got the number -1",
    ],
    [
      // 65,536 * 65,536 is 0 in 32 bits.
      () => cells.arrangeInGrid({ rows: 65_536, cols: 65_536 }),
      "Mobject.arrangeInGrid: rows × cols is 65,536 × 65,536 = 4,294,967,296; the limit is 100,000",
    ],
    [
      () => m.ArrowVectorField(([x]) => [x, 1], { xRange: [0, 999, 1], yRange: [0, 100, 1] }),
      "ArrowVectorField: xRange × yRange is 1,000 × 101 = 101,000; the limit is 100,000",
    ],
    [
      () => m.StreamLines(() => [1, 0], { xRange: [0, 90_000, 1], yRange: [0, 90_000, 1] }),
      "StreamLines: xRange × yRange is 90,001 × 90,001 = 8,100,180,001; the limit is 100,000",
    ],
    [
      () => m.StreamLines(() => [1, 0], { nRepeats: 100_000 }),
      "StreamLines: nRepeats × xRange × yRange is 100,000 × 33 × 17 = 56,100,000; the limit is 100,000",
    ],
    [
      () => m.StreamLines(() => [1, 0], { dt: 0.0001 }),
      "StreamLines: nRepeats × xRange × yRange × virtualTime / dt is 1 × 33 × 17 × 30,001 = 16,830,561; the limit is 5,000,000",
    ],
    [
      spring(10_000),
      "Graph: the vertices × the vertices × iterations is 101 × 101 × 10,000 = 102,010,000; the limit is 50,000,000",
    ],
    [() => m.thickDiagonal(317), "thickDiagonal: dim × dim is 317 × 317 = 100,489; the limit is 100,000"],
    [
      () => m.Text("\t\ta", { tabWidth: 60_000 }),
      "Text: the tabs × tabWidth is 2 × 60,000 = 120,000; the limit is 100,000",
    ],
    [
      () => m.Code({ codeString: "\t\ta", tabWidth: 60_000 }),
      "Code: the tabs × tabWidth is 2 × 60,000 = 120,000; the limit is 100,000",
    ],
    [
      () => m.Square().repeat(30_000),
      "Mobject.repeat: count × the curves of the object is 30,000 × 4 = 120,000; the limit is 100,000",
    ],
  ];
  for (const [make, message] of wrong) expect(make).toThrow(expect.objectContaining({ message }));
  expect(m.thickDiagonal(316)).toHaveLength(316);
  // The steps of a calculation make no curve: they have a larger limit.
  expect(m.StreamLines(swirl, { dt: 0.01, maxAnchorsPerLine: 20 }).streamLines.length).toBeGreaterThan(500);
  expect(spring(1000)).not.toThrow();
  expect(() => cells.arrangeInGrid({ rows: 1000, cols: 100 })).not.toThrow();
});

test("curves added to a path of many curves keep the path", async () => {
  await using _run = await videoRun(await pageEngine());
  // 60,000 * 100,000 does not fit 32 bits.
  const flat = m.Line([0, 0], [1, 0]).insertNCurves(59_999);
  expect(flat.insertNCurves(40_000).getNumCurves()).toBe(100_000);
  expect(flat.getEnd()[0]).toBeCloseTo(1, 9);
});

test("the error of a count is at the line of the call", async () => {
  await using _run = await videoRun(await pageEngine());
  let line = 0;
  const found = await firstError(
    () =>
      moving((s) => {
        line = here() + 1;
        s.add(m.RegularPolygon(-1));
      }),
    1,
  );
  expect(found).toEqual({
    message: "RegularPolygon: n must be a whole number >= 3; got the number -1",
    hint: undefined,
    line,
  });
});
