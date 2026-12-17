import { expect, test } from "vitest";

import { kit } from "../index.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

test("overflow is red", async () => {
  await using run = await videoRun(await nodeEngine());
  const slot = kit.Slot(0.0, -2.9, 250.0, 0.0082, { width: 1.6 });
  const filled = slot.contents([[450.0, "new"]]);
  expect(filled.submobjects.length).toBe(2);
  expect(filled.submobjects[1]?.getFillColor()).toBe(kit.LOSS);
  expect(filled.submobjects[0]?.top()).toBeCloseTo(slot.capY(), 9);
});
