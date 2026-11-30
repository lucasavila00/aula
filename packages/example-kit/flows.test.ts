import { expect, test } from "vitest";
import { Rectangle } from "@beff/lonim";
import { CASH, LIAB, Stream, rope } from "./index.ts";

test("stream flows and hides", () => {
  const s = Stream(
    [
      [0.0, 0.0],
      [4.0, 0.0],
    ],
    CASH,
    {},
  );
  const before = s.submobjects[0]!.getX();
  s.update(0.4);
  expect(s.submobjects[0]!.getX() > before, "the first dot moves forward").toBe(true);
  s.hide();
  expect(!s.hasUpdaters() && s.submobjects[0]!.getFillOpacity() === 0.0, "a hidden stream stops and is invisible").toBe(
    true,
  );
  const branch = s.branch(
    [
      [0.0, 0.0],
      [1.0, 0.0],
    ],
    0.5,
  );
  expect(branch.submobjects.length).toBe(3);
});

test("rope follows", () => {
  const r = Rectangle({ width: 0.2, height: 0.2 }).moveTo([1.0, 0.0]);
  const line = rope(
    () => [0.0, 0.0],
    () => r.getCenter(),
    LIAB,
    1.5,
  );
  r.shift([1.0, 1.0]);
  line.update(0.1);
  expect(line.getEnd()[0]).toBeCloseTo(2.0, 9);
  expect(line.getEnd()[1]).toBeCloseTo(1.0, 9);
});
