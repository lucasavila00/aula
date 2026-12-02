import { m, renderScene } from "@beff/aula";
import { expect, test } from "vitest";

import { framePng } from "./frame-png.ts";

test("a circle fades in, with no narration", () => {
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1 })), { runTime: 1 });
  });
  expect(run.frames).toBe(15);
  expect(run.trace).toHaveLength(15);
  const first = run.trace[0]?.[0];
  const last = run.trace[14]?.[0];
  expect(first?.closed).toBe(true);
  expect(first?.points.length).toBeGreaterThan(0);
  expect(first?.strokeOpacity).toBeLessThan(last?.strokeOpacity ?? 0);
  expect(last?.strokeOpacity).toBeCloseTo(1);
  const start = framePng(run.lottie, 0);
  const end = framePng(run.lottie, 14);
  expect(Array.from(start.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(end).not.toEqual(start);
});
