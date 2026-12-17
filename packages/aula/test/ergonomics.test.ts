// Manim's Python habits in JS: one Mobject for each node (`===`), group indexing, `length` and
// iteration, `tracker.animate(opts)`, and `s.bringToFront` / `s.bringToBack`.
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, renderChapter, say, videoRun } from "../src/index.ts";
import { estimateNarration, getG2pMemoized, narrationScript } from "aula-engine";
import { resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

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
  const narration = estimateNarration(engine, narrationScript(engine, project, [])[0] ?? [], "en");
  const render = renderChapter(project, 0, { narration });
  if (!render.ok) throw new Error(render.diagnostics.map((d) => d.message).join("\n"));
}

test("each node has one Mobject, so === compares nodes", async () => {
  await using run = await videoRun(await nodeEngine());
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
  await using run = await videoRun(await nodeEngine());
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
  await using run = await videoRun(await nodeEngine());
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
  await using run = await videoRun(await nodeEngine());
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
  await using run = await videoRun(await nodeEngine());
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
  await using run = await videoRun(await nodeEngine());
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
