import { expect, test } from "vitest";

import { kit } from "../index.ts";
import { DIM, INK } from "../palette.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

test("glyphs build", async () => {
  await using run = await videoRun(await nodeEngine());
  const f = kit.figure({ color: kit.LIAB, label: "depositor" });
  expect(f.submobjects.length).toBe(2);
  expect(f.submobjects[0]?.width).toBeCloseTo(0.48, 6);
  expect(kit.actor("court", kit.VIOLET, null, 19.0).submobjects.length).toBe(2);
  expect(kit.ruler(0.0, 1.0, 2.0, INK, 0.14).height).toBeCloseTo(1.0, 9);
  expect(kit.document(kit.VIOLET, 0.5, 0.62).submobjects[1]?.submobjects.length).toBe(4);
  expect(kit.padlock(DIM, 1.0).height).toBeGreaterThan(0.2);
});
