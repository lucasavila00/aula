import { expect, test } from "vitest";
import { m, videoRun } from "@beff/aula";
import { kit } from "../index.ts";
import { nodeEngine } from "@beff/aula/node";

test("stream reads its rate and opacity trackers", async () => {
  await using run = await videoRun(await nodeEngine());
  const s = kit.Stream(
    [
      [0.0, 0.0],
      [4.0, 0.0],
    ],
    kit.CASH,
    {},
  );
  const before = s.submobjects[0].getX();
  s.update(0.4);
  expect(s.submobjects[0].getX() > before, "the first dot moves forward").toBe(true);
  s.rate.setValue(0.0);
  s.opacity.setValue(0.0);
  const stopped = s.submobjects[0].getX();
  s.update(0.4);
  expect(s.submobjects[0].getX(), "rate 0 stops the dots").toBeCloseTo(stopped, 9);
  expect(s.submobjects[0].getFillOpacity(), "opacity 0 hides the dots").toBe(0.0);
  const branch = s.branch(
    [
      [0.0, 0.0],
      [1.0, 0.0],
    ],
    0.5,
  );
  expect(branch.submobjects.length).toBe(3);
  expect(branch.rate !== s.rate && branch.opacity !== s.opacity, "a branch has its own trackers").toBe(true);
});

test("rope follows", async () => {
  await using run = await videoRun(await nodeEngine());
  const r = m.Rectangle({ width: 0.2, height: 0.2 }).moveTo([1.0, 0.0]);
  const line = kit.rope(
    () => [0.0, 0.0],
    () => r.getCenter(),
    kit.LIAB,
    1.5,
  );
  r.shift([1.0, 1.0]);
  line.update(0.1);
  expect(line.getEnd()[0]).toBeCloseTo(2.0, 9);
  expect(line.getEnd()[1]).toBeCloseTo(1.0, 9);
});
