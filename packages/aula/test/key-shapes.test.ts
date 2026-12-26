// A shape that code draws again (`alwaysRedraw`, an updater) has key shapes in the scene, on the progress of its play.
// Between two of them the painter draws a line, or a step when the two shapes have no line between them.
import { pageEngine } from "aula-engine/test";
import { expect, test } from "vitest";

import { m, videoRun } from "../src/index.ts";
import { sceneOf } from "./scene.ts";

/** The most that a point of a key shape can be from the shape that the code drew, in pixels: 0.1, and the scene rounds. */
const ERROR = 0.102;

/** Two boxes that move by `left` and `right` in one play, and an arrow from one to the other. */
const arrow =
  (left: m.Point, right: m.Point, runTime: number, rateFunc: m.RateFunc) =>
  (s: m.Scene): void => {
    const a = m.Square({ sideLength: 1 }).shift([-3, 0]);
    const b = m.Square({ sideLength: 1 }).shift([2, 0]);
    s.add(
      a,
      b,
      m.alwaysRedraw(() => m.Arrow(a.getRight(), b.getLeft())),
    );
    s.play(a.animate.shift(left), b.animate.shift(right), { runTime, rateFunc });
  };

/** A tracker that goes from 0 to `end` in 1 second, and what `draw` draws of its value. */
const drawn =
  (end: number, draw: (value: number) => m.Mobject) =>
  (s: m.Scene): void => {
    const t = m.ValueTracker(0);
    s.add(m.alwaysRedraw(() => draw(t.getValue())));
    s.play(t.animate.setValue(end));
  };

test("a shape that follows a straight move has two key shapes, for a move of any length", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const runTime of [1, 4]) {
    const { keys, error } = await sceneOf(arrow([0, 2], [0, 2], runTime, m.smooth));
    // The line of the arrow and its tip.
    expect(keys.map((of) => of.length)).toEqual([2, 2]);
    expect(error).toBeLessThan(ERROR);
  }
});

test("at half a frame, a moving object and the arrow that follows it are halfway", async () => {
  await using _run = await videoRun(await pageEngine());
  // The boxes and the arrow move by 2 pixels in each frame.
  const { halfway } = await sceneOf(arrow([2, 0], [2, 0], 1, m.linear));
  expect(halfway).toBeLessThan(0.01);
});

test("a shape that turns has the key shapes that its movement needs", async () => {
  await using _run = await videoRun(await pageEngine());
  const { keys, error } = await sceneOf(arrow([0, 2], [0, -2], 4, m.smooth));
  expect(keys).toHaveLength(2);
  for (const of of keys) {
    expect(of.length).toBeGreaterThan(2);
    expect(of.length).toBeLessThan(30);
  }
  expect(error).toBeLessThan(ERROR);
});

test("a number that changes its digits changes in steps", async () => {
  await using _run = await videoRun(await pageEngine());
  // The digits change, and their number of points too or not (6 and 9).
  const { keys, error } = await sceneOf(drawn(9, (value) => m.Integer(Math.round(value))));
  const steps = keys.flat().filter((key) => key.step);
  expect(steps).toHaveLength(9);
  expect(error).toBeLessThan(ERROR);
});

test("a jump of the function is a move of one step", async () => {
  await using _run = await videoRun(await pageEngine());
  const { keys } = await sceneOf(drawn(1, (value) => m.Dot([value < 0.5 ? -2 : 2, 0])));
  // The dot before the jump, and the dot after it.
  expect(keys.map((of) => of.length)).toEqual([2]);
  const [before, after] = keys.flat();
  expect((after?.at ?? 0) - (before?.at ?? 0)).toBeLessThan(0.02);
});
