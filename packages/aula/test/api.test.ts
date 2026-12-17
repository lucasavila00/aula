// The calls of docs/agents/api.md on the engine component: options objects, points, animate, updaters, begin and finish, fades and groups.
import { expect, test } from "vitest";

import { m, videoRun } from "../src/index.ts";
import { nodeEngine } from "../src/node.ts";

test("calls: no new, positional arguments, then one options object", async () => {
  await using run = await videoRun(await nodeEngine());
  const circle = m.Circle({ radius: 1 }).setFill(m.YELLOW, { opacity: 0.5 });
  const label = m.Text("cash", { fontSize: 24, color: m.WHITE }).nextTo(circle, m.UP, { buff: 0.1 });
  const arrow = m.Arrow([-2, 0], [2, 0], { buff: 0 });
  const group = m.VGroup(circle, label).toEdge(m.LEFT, { buff: m.MED_LARGE_BUFF });
  const animations = [m.FadeIn(group, { shift: m.UP }), m.GrowArrow(arrow)];
  expect(label.bottom()).toBeGreaterThan(circle.top());
  expect(group.submobjects.length).toBe(2);
  expect(animations.length).toBe(2);
});

test("points are pairs, and vector helpers replace operators", async () => {
  await using run = await videoRun(await nodeEngine());
  const a: m.Point = [1, 2];
  const b = m.add(a, m.mul(m.RIGHT, 3)); // [4, 2]
  const middle = m.interpolate(a, b, 0.5); // [2.5, 2]
  const length = m.norm(m.sub(b, a)); // 3
  expect(b).toEqual([4, 2]);
  expect(middle).toEqual([2.5, 2]);
  expect(length).toBe(3);
});

test("animate, updaters and trackers", async () => {
  await using run = await videoRun(await nodeEngine());
  const dot = m.Dot([0, 0]);
  const move = dot.animate.shift(m.RIGHT).setColor(m.YELLOW);
  const slide = dot.animate({ rateFunc: m.linear }).shift(m.UP);
  const level = m.ValueTracker(0);
  const bar = m.alwaysRedraw(() => m.Rectangle({ width: 0.4, height: 0.1 + level.getValue() }));
  const grow = level.animate.setValue(2);
  expect(move).toBeInstanceOf(m.Animation);
  expect(slide).toBeInstanceOf(m.Animation);
  expect(grow).toBeInstanceOf(m.Animation);
  level.setValue(1);
  bar.update(0);
  expect(bar.height).toBeCloseTo(1.1, 6);
});

test("begin and finish play an animation to its end off stage, as in Manim", async () => {
  await using run = await videoRun(await nodeEngine());
  const box = m.Square({ sideLength: 1 });
  const move = box.animate.moveTo([2, 0]);
  move.begin();
  move.finish();
  expect(box.getX()).toBeCloseTo(2, 9);
});

test("the animate builder has the methods that api.md lists, and no setWidth", async () => {
  await using run = await videoRun(await nodeEngine());
  const box = m.Square({ sideLength: 1 });
  const listed = [
    "shift",
    "moveTo",
    "nextTo",
    "toEdge",
    "toCorner",
    "alignTo",
    "rotate",
    "putStartAndEndOn",
    "arrange",
    "arrangeInGrid",
    "scale",
    "stretch",
    "scaleToFitWidth",
    "scaleToFitHeight",
    "stretchToFitWidth",
    "stretchToFitHeight",
    "replace",
    "setColor",
    "setFill",
    "setStroke",
    "setOpacity",
    "fade",
    "become",
    "applyFunction",
  ];
  const kinds = (names: string[]) => names.map((name) => `${name}: ${typeof Reflect.get(box.animate, name)}`);
  expect(kinds(listed).filter((k) => !k.endsWith("function"))).toMatchInlineSnapshot(`[]`);
  expect(kinds(["setWidth", "setHeight"])).toMatchInlineSnapshot(`
    [
      "setWidth: undefined",
      "setHeight: undefined",
    ]
  `);
  const fit = box.animate.scaleToFitWidth(3);
  fit.begin();
  fit.finish();
  expect(box.width).toBeCloseTo(3, 9);
});

test("fades and groups take the options that api.md lists", async () => {
  await using run = await videoRun(await nodeEngine());
  const label = m.Text("cash");
  const coin = m.Dot([0, 0]);
  const bars = [m.Rectangle({ width: 0.4, height: 1 }), m.Rectangle({ width: 0.4, height: 2 })];
  for (const fade of [m.FadeIn(label, { shift: m.UP, scale: 0.5 }), m.FadeOut(coin, { targetPosition: [3, -2] })]) {
    fade.begin();
    fade.finish();
  }
  const grow = m.LaggedStart(...bars.map((b) => m.GrowFromEdge(b, m.DOWN)), { lagRatio: 0.2 });
  grow.begin();
  grow.finish();
  expect(bars.map((b) => b.height.toFixed(3))).toMatchInlineSnapshot(`
    [
      "1.000",
      "2.000",
    ]
  `);
});
