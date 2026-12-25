// Manim's Python habits in JS: one Mobject for each node (`===`), group indexing, `length` and
// iteration, `tracker.animate(opts)`, and `s.bringToFront` / `s.bringToBack`.
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, renderChapter, say, videoRun } from "../src/index.ts";
import { estimateNarration, getEngine, narrationScript } from "aula-engine";
import { resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const theme: m.ThemePart = {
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
};

/** Draws a chapter with `move` as its one move. */
async function runMove(move: (s: m.Scene) => void): Promise<void> {
  // The card is a scene outside a chapter: Manim's run times hold there.
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "ergonomics",
      music: false,
      title: say`Ergonomics`,
      theme: m.mergeTheme(theme, { picture: { card: move } }),
      chapters: [],
    }),
  );
  const narration = estimateNarration(tested, narrationScript(tested, project, [])[0] ?? [], "en");
  const render = renderChapter(project, 0, { voice: "aula/george", narration });
  if (!render.ok) throw new Error(render.diagnostics.map((d) => d.message).join("\n"));
}

test("each node has one Mobject, so === compares nodes", async () => {
  await using _run = await videoRun(await pageEngine());
  const circle = m.Circle();
  const square = m.Square();
  const group = m.VGroup(circle, square);
  expect(group.submobjects[0] === circle).toBe(true);
  expect(group.getFamily().map((x) => [circle, square, group].indexOf(x))).toMatchInlineSnapshot(`
    [
      2,
      0,
      1,
    ]
  `);
  expect(group.submobjects.filter((x) => x !== circle)).toEqual([square]);
  const copy = circle.copy();
  expect(copy === circle).toBe(false);
  expect(m.VGroup(copy)[0] === copy).toBe(true);
  const formula = m.MathTex("a", "+", "b");
  expect(m.VGroup(formula)[0] === formula).toBe(true);
  expect(formula.indexOfPart(formula.getPartByTex("b") ?? formula)).toMatchInlineSnapshot(`2`);
});

test("targets and the axes of Axes keep one Mobject per node", async () => {
  await using _run = await videoRun(await pageEngine());
  const dot = m.Dot();
  const made = dot.generateTarget();
  const axes = m.Axes();
  expect({
    target: made === dot.target,
    xAxis: axes.xAxis === axes[0],
    yAxis: axes.yAxis === axes[1],
  }).toMatchInlineSnapshot(`
    {
      "target": true,
      "xAxis": true,
      "yAxis": true,
    }
  `);
});

test("a group indexes, counts and iterates its submobjects", async () => {
  await using _run = await videoRun(await pageEngine());
  const dots = [m.Dot([0, 0]), m.Dot([1, 0]), m.Dot([2, 0])];
  const group = m.VGroup(...dots);
  expect([group[0] === dots[0], group[2] === dots[2], group[-1] === dots[2], group[3]]).toMatchInlineSnapshot(`
    [
      true,
      true,
      true,
      undefined,
    ]
  `);
  expect(group.length).toBe(3);
  expect([...group].map((x) => x.getX())).toMatchInlineSnapshot(`
    [
      0,
      1,
      2,
    ]
  `);
  let n = 0;
  for (const dot of group) n += dot === dots[n] ? 1 : 0;
  expect(n).toBe(3);
});

test("a mobject with points of its own is item 0 of itself, as Manim's split()", async () => {
  await using _run = await videoRun(await pageEngine());
  const arrow = m.Arrow([0, 0], [2, 0], { buff: 0 });
  const tip = arrow.getTip();
  expect([arrow.length, arrow[0] === arrow, arrow[1] === tip, arrow[-1] === tip, arrow[2]]).toEqual([
    2,
    true,
    true,
    true,
    undefined,
  ]);
  expect([...arrow].map((x) => (x === arrow ? "arrow" : x === tip ? "tip" : "other"))).toEqual(["arrow", "tip"]);
  const dot = m.Dot();
  expect([dot.length, dot[0] === dot, [...dot].length]).toEqual([1, true, 1]);
});

test("tracker.animate takes the animation options, as mob.animate does", async () => {
  await using _run = await videoRun(await pageEngine());
  const level = m.ValueTracker(0);
  const values: string[] = [];
  await runMove((s) => {
    s.add(m.Dot().addUpdater(() => values.push(level.getValue().toFixed(2))));
    s.play(level.animate({ rateFunc: m.linear }).setValue(3));
  });
  // Linear: the same step on each frame, up to 3.
  expect(values.join(" ")).toMatchInlineSnapshot(
    `"0.05 0.10 0.15 0.20 0.25 0.30 0.35 0.40 0.45 0.50 0.55 0.60 0.65 0.70 0.75 0.80 0.85 0.90 0.95 1.00 1.05 1.10 1.15 1.20 1.25 1.30 1.35 1.40 1.45 1.50 1.55 1.60 1.65 1.70 1.75 1.80 1.85 1.90 1.95 2.00 2.05 2.10 2.15 2.20 2.25 2.30 2.35 2.40 2.45 2.50 2.55 2.60 2.65 2.70 2.75 2.80 2.85 2.90 2.95 3.00"`,
  );
  const step = level.animate.incrementValue(1);
  step.begin();
  step.finish();
  expect(level.getValue()).toBe(4);
});

test("bringToFront and bringToBack change the drawing order", async () => {
  await using _run = await videoRun(await pageEngine());
  const [a, b, c] = [m.Square(), m.Circle(), m.Triangle()];
  const order: string[][] = [];
  const names = (s: m.Scene) =>
    s.getTopLevelMobjects().map((x) => (x === a ? "a" : x === b ? "b" : x === c ? "c" : "?"));
  await runMove((s) => {
    s.add(a, b, c);
    order.push(names(s));
    s.bringToFront(a);
    order.push(names(s));
    s.bringToBack(c, b);
    order.push(names(s));
    s.remove(a);
    s.bringToBack(a);
    order.push(names(s));
  });
  expect(order).toMatchInlineSnapshot(`
    [
      [
        "a",
        "b",
        "c",
      ],
      [
        "b",
        "c",
        "a",
      ],
      [
        "c",
        "b",
        "a",
      ],
      [
        "a",
        "c",
        "b",
      ],
    ]
  `);
});

/** The handles that the engine makes for the lists of Mobjects while `run` runs. */
function listedBy(run: () => void): number {
  const { prototype } = getEngine(tested).engine.Mobject;
  const names = ["children", "family"] as const;
  const methods = names.map((name) => Object.getOwnPropertyDescriptor(prototype, name) ?? {});
  let made = 0;
  for (const [i, name] of names.entries()) {
    const method: (this: unknown) => unknown[] = methods[i]?.value;
    const value = function (this: unknown): unknown[] {
      const list = method.call(this);
      made += list.length;
      return list;
    };
    Object.defineProperty(prototype, name, { ...methods[i], value });
  }
  run();
  for (const [i, name] of names.entries()) Object.defineProperty(prototype, name, methods[i] ?? {});
  return made;
}

/** The centers of the Mobjects of a list. */
const places = (list: readonly m.Mobject[]): m.Point[] => list.map((x) => x.getCenter());

test("a loop that reads the lists of a group gets each list from the engine one time", async () => {
  await using _run = await videoRun(await pageEngine());
  const reads: Record<string, (group: m.Mobject, i: number) => unknown> = {
    submobjects: (group, i) => group.submobjects[i],
    index: (group, i) => group[i],
    length: (group) => group.length,
    iteration: (group) => [...group],
    split: (group) => group.split(),
    getFamily: (group, i) => group.getFamily()[i],
  };
  const made = Object.entries(reads).map(([name, read]) => {
    const counts = [10, 100].map((n) => {
      const group = m.VGroup(...Array.from({ length: n }, () => m.Dot()));
      return listedBy(() => {
        for (let i = 0; i < n; i++) read(group, i);
      });
    });
    return `${name}: ${counts.join(" ")}`;
  });
  // A family has the group too.
  expect(made).toEqual([
    "submobjects: 10 100",
    "index: 10 100",
    "length: 10 100",
    "iteration: 10 100",
    "split: 10 100",
    "getFamily: 11 101",
  ]);
});

test("the lists of a group follow each change of its tree", async () => {
  await using _run = await videoRun(await pageEngine());
  const [a, b, c, d] = [m.Dot([0, 0]), m.Dot([1, 0]), m.Dot([2, 0]), m.Dot([3, 0])];
  const inner = m.VGroup(a, b);
  const outer = m.VGroup(inner, c);
  const name = (x: m.Mobject): string =>
    ["a", "b", "c", "d", "inner", "outer"][[a, b, c, d, inner, outer].indexOf(x)] ?? "new";
  const seen: string[] = [];
  const look = (change: string): void => {
    // A copy reads the lists of the engine with no list of this group.
    const [children, family] = [outer.submobjects, outer.getFamily()];
    const copy = outer.copy();
    expect(places(children)).toEqual(places(copy.submobjects));
    expect(places(family)).toEqual(places(copy.getFamily()));
    seen.push(`${change}: ${children.map(name).join(" ")} / ${family.map(name).join(" ")}`);
  };
  look("made");
  outer.add(d);
  look("add");
  inner.remove(a);
  look("remove from inner");
  outer.insert(0, a);
  look("insert");
  outer.addToBack(d);
  look("addToBack");
  outer.sort((p) => p[0]);
  look("sort");
  outer.submobjects.reverse();
  outer.getFamily().pop();
  look("a change of the array of a read");
  outer.shift([1, 0]);
  look("shift");
  inner.become(m.VGroup(m.Square(), m.Circle(), m.Dot()));
  look("become of inner");
  await runMove((s) => {
    // A run frees the objects of the run before it: this group is of this run.
    const group = m.VGroup(m.Dot([-1, 0]), m.Dot([1, 0]));
    const target = m.VGroup(m.Dot([0, 1]), m.Dot([0, 2]), m.Dot([0, 3]));
    const counts: number[] = [group.length];
    group.addUpdater(() => counts.push(group.submobjects.length));
    s.add(group);
    s.play(m.Transform(group, target), { runTime: 0.1 });
    s.wait(0.1);
    expect(places(group.submobjects)).toEqual(places(group.copy().submobjects));
    seen.push(`transform to three: ${String(counts[0])} ${String(counts.at(-1))}`);
  });
  expect(seen).toMatchInlineSnapshot(`
    [
      "made: inner c / outer inner a b c",
      "add: inner c d / outer inner a b c d",
      "remove from inner: inner c d / outer inner b c d",
      "insert: a inner c d / outer a inner b c d",
      "addToBack: d a inner c / outer d a inner b c",
      "sort: a inner c d / outer a inner b c d",
      "a change of the array of a read: a inner c d / outer a inner b c d",
      "shift: a inner c d / outer a inner b c d",
      "become of inner: a inner c d / outer a inner new new new c d",
      "transform to three: 2 3",
    ]
  `);
});

test("a make function of alwaysRedraw reads the same members of a group on each frame", async () => {
  await using _run = await videoRun(await pageEngine());
  const read: string[] = [];
  await runMove((s) => {
    // The parts of a copy have no Mobject before the first read, which is in the make function.
    const group = m.VGroup(...Array.from({ length: 3 }, (_, i) => m.Dot([i, 0]))).copy();
    s.add(m.alwaysRedraw(() => m.Line(group.submobjects[0]?.getCenter() ?? m.UP, group[-1]?.getCenter() ?? m.UP)));
    s.add(m.Dot().addUpdater(() => read.push(group.submobjects.map((x) => x.getX()).join(" "))));
    s.wait(0.1);
  });
  expect(new Set(read)).toEqual(new Set(["0 1 2"]));
});
