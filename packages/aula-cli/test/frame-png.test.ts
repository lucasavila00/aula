import { m, renderScene, videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { framePng } from "./frame-png.ts";
import { nodeEngine } from "@beff/aula/node";

test("a circle fades in, with no narration", async () => {
  await using opened = await videoRun(await nodeEngine());
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1 })), { runTime: 1 });
  }, {});
  expect(run.frames).toBe(60);
  expect(run.trace).toHaveLength(60);
  const first = run.trace[0]?.[0];
  const last = run.trace[59]?.[0];
  expect(first?.closed).toBe(true);
  expect(first?.points.length).toBeGreaterThan(0);
  expect(first?.strokeOpacity).toBeLessThan(last?.strokeOpacity ?? 0);
  expect(last?.strokeOpacity).toBeCloseTo(1);
  const start = framePng(run.scene, 0);
  const end = framePng(run.scene, 59);
  expect(Array.from(start.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(end).not.toEqual(start);
});
