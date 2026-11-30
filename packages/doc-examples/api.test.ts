// The examples of docs/agents/api.md. Each region is one code block of the page.
import { expect, test } from "vitest";
import { m } from "@beff/aula";

test("calls: no new, positional arguments, then one options object", () => {
  // #region calls
  const circle = m.Circle({ radius: 1 }).setFill(m.YELLOW, { opacity: 0.5 });
  const label = m.Text("cash", { fontSize: 24, color: m.WHITE }).nextTo(circle, m.UP, { buff: 0.1 });
  const arrow = m.Arrow([-2, 0], [2, 0], { buff: 0 });
  const group = m.VGroup(circle, label).toEdge(m.LEFT, { buff: m.MED_LARGE_BUFF });
  const animations = [m.FadeIn(group, { shift: m.UP }), m.GrowArrow(arrow)];
  // #endregion calls
  expect(label.bottom()).toBeGreaterThan(circle.top());
  expect(group.submobjects.length).toBe(2);
  expect(animations.length).toBe(2);
});

test("points are pairs, and vector helpers replace operators", () => {
  // #region points
  const a: m.Point = [1, 2];
  const b = m.add(a, m.mul(m.RIGHT, 3)); // [4, 2]
  const middle = m.lerp(a, b, 0.5); // [2.5, 2]
  const length = m.norm(m.sub(b, a)); // 3
  // #endregion points
  expect(b).toEqual([4, 2]);
  expect(middle).toEqual([2.5, 2]);
  expect(length).toBe(3);
});

test("animate, updaters and trackers", () => {
  // #region animate
  const dot = m.Dot([0, 0]);
  const move = dot.animate.shift(m.RIGHT).setColor(m.YELLOW);
  const slide = dot.animate({ rateFunc: m.linear }).shift(m.UP);
  const level = m.ValueTracker(0);
  const bar = m.alwaysRedraw(() => m.Rectangle({ width: 0.4, height: 0.1 + level.getValue() }));
  const grow = level.animate.setValue(2);
  // #endregion animate
  expect(move).toBeInstanceOf(m.Animation);
  expect(slide).toBeInstanceOf(m.Animation);
  expect(grow).toBeInstanceOf(m.Animation);
  level.setValue(1);
  bar.update(0);
  expect(bar.height).toBeCloseTo(1.1, 6);
});

test("settle plays animations to their end off stage", () => {
  // #region settle
  const box = m.Square({ sideLength: 1 });
  m.settle(box.animate.moveTo([2, 0]));
  // #endregion settle
  expect(box.getX()).toBeCloseTo(2, 9);
});

test("formulas: parts, colours and matching transforms", () => {
  // #region formulas
  const pythagoras = m.MathTex("a^2", "+", "b^2", "=", "c^2", { fontSize: 60 });
  pythagoras.setColorByTex("c", m.YELLOW);
  const solved = m.MathTex("c^2", "=", "a^2", "+", "b^2", { fontSize: 60 });
  const swap = m.TransformMatchingTex(pythagoras, solved, { pathArc: m.PI / 2 });
  const words = m.Tex("the area is $\\pi r^2$");
  const named = m.MathTex("{{E}} = {{m}}{{c^2}}").getPartByTex("c^2");
  // #endregion formulas
  expect(pythagoras.submobjects.length).toBe(5);
  expect(pythagoras.submobjects[4]?.getFillColor()).toBe(m.YELLOW);
  expect(swap).toBeInstanceOf(m.Animation);
  expect(words.texStrings).toEqual(["the area is $\\pi r^2$"]);
  expect(named?.submobjects.length).toBe(2);
});
