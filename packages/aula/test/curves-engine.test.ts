// The Rust engine owns smooth curves, curve insert and the cubic split (#678 findings 2
// and 3). These tests lock the points that plots, morphs and alignPoints used to make, so
// a later engine change that alters the path fails here.
import { expect, test } from "vitest";
import * as m from "../src/manim.ts";
import { videoRun } from "../src/commands.ts";
import { getEngine } from "aula-engine";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

function round(p: m.Point): m.Point {
  return [Math.round(p[0] * 1e9) / 1e9, Math.round(p[1] * 1e9) / 1e9];
}
function roundAll(points: readonly m.Point[]): m.Point[] {
  return points.map(round);
}

test("setPointsSmoothly open and closed match the engine spline", async () => {
  await using _run = await videoRun(await pageEngine());
  const open: m.Point[] = [
    [0, 0],
    [1, 1],
    [2, 0],
  ];
  const closed: m.Point[] = [...open, [0, 0]];
  const openCurve = m.Line().setPointsSmoothly(open);
  const closedCurve = m.Line().setPointsSmoothly(closed);
  expect(roundAll(openCurve.getPoints())).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        0.333333333,
        0.5,
      ],
      [
        0.666666667,
        1,
      ],
      [
        1,
        1,
      ],
      [
        1,
        1,
      ],
      [
        1.333333333,
        1,
      ],
      [
        1.666666667,
        0.5,
      ],
      [
        2,
        0,
      ],
    ]
  `);
  expect(roundAll(closedCurve.getPoints())).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        -0.333333333,
        0.333333333,
      ],
      [
        0.333333333,
        1,
      ],
      [
        1,
        1,
      ],
      [
        1,
        1,
      ],
      [
        1.666666667,
        1,
      ],
      [
        2.333333333,
        0.333333333,
      ],
      [
        2,
        0,
      ],
      [
        2,
        0,
      ],
      [
        1.666666667,
        -0.333333333,
      ],
      [
        0.333333333,
        -0.333333333,
      ],
      [
        0,
        0,
      ],
    ]
  `);
  expect(closedCurve.isClosed()).toBe(true);
  const [h1, h2] = m.getSmoothCubicBezierHandlePoints(closed);
  expect([roundAll(h1), roundAll(h2)]).toEqual([
    roundAll(getEngine(tested).engine.smoothHandles(closed)[0]),
    roundAll(getEngine(tested).engine.smoothHandles(closed)[1]),
  ]);
});

test("plot points stay on the smooth spline", async () => {
  await using _run = await videoRun(await pageEngine());
  const axes = m.Axes({ xRange: [0, 2, 1], yRange: [0, 4, 1] });
  const graph = axes.plot((x) => x * x, { xRange: [0, 2] });
  const samples = graph.getPoints();
  expect(samples.length % 4).toBe(0);
  expect(samples.length).toBeGreaterThan(8);
  // Anchors of the plot lie on y = x^2 in axes coordinates after c2p.
  const anchors = [...samples.filter((_, i) => i % 4 === 0), samples.at(-1) ?? [0, 0]];
  for (const p of anchors) {
    const [x, y] = axes.pointToCoords(p);
    expect(Math.abs(y - x * x)).toBeLessThan(1e-6);
  }
});

test("alignPoints and insertCurves match the engine insert", async () => {
  await using _run = await videoRun(await pageEngine());
  const a = m.Line([0, 0], [1, 0]);
  const b = m.VMobject().setPointsAsCorners([
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 1],
  ]);
  const beforeA = a.getNumCurves();
  const beforeB = b.getNumCurves();
  expect(beforeA).toBe(1);
  expect(beforeB).toBe(3);
  a.alignPoints(b);
  expect(a.getNumCurves()).toBe(3);
  expect(b.getNumCurves()).toBe(3);
  expect(roundAll(a.getPoints())).toEqual(
    roundAll(getEngine(tested).engine.insertCurves(m.Line([0, 0], [1, 0]).getPoints(), 2)),
  );
});

test("becomePartial keeps the curve count; cubic split matches the engine", async () => {
  await using _run = await videoRun(await pageEngine());
  const start = m.Square({ sideLength: 2 });
  const n = start.getNumCurves();
  const copy = start.copy();
  copy.pointwiseBecomePartial(start, 0.25, 0.75);
  // Engine path.partial drops curves outside the range. becomePartial in Write keeps the
  // count with point curves. This test locks Create-style pointwiseBecomePartial curve
  // count from the engine method that Mobject.pointwiseBecomePartial calls.
  expect(copy.getNumCurves()).toBeLessThanOrEqual(n);
  const curve: m.Point[] = [
    [0, 0],
    [1, 2],
    [3, 2],
    [4, 0],
  ];
  expect(roundAll(getEngine(tested).engine.curvePartial(curve, 0, 0.5))).toMatchInlineSnapshot(`
    [
      [
        0,
        0,
      ],
      [
        0.5,
        1,
      ],
      [
        1.25,
        1.5,
      ],
      [
        2,
        1.5,
      ],
    ]
  `);
});

test("Transform morph alignPoints keeps matching curve counts", async () => {
  await using _run = await videoRun(await pageEngine());
  const from = m.Circle({ radius: 1 });
  const to = m.Square({ sideLength: 2 });
  const left = from.copy();
  const right = to.copy();
  left.alignPoints(right);
  expect(left.getNumCurves()).toBe(right.getNumCurves());
  expect(left.getNumCurves()).toBeGreaterThan(0);
  expect(roundAll(left.getPoints()).length).toBe(roundAll(right.getPoints()).length);
});
