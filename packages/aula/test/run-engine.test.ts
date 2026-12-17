import { Capabilities } from "@beff/diy";
import type { EngineCapability } from "aula-engine";
import { expect, test } from "vitest";

import { m, videoRun } from "../src/index.ts";
import { nodeEngine } from "../src/node.ts";

test("the authoring API works only in an open aula run", async () => {
  const outside = "the authoring API (m.*) ran outside an aula run";
  expect(() => m.Circle()).toThrow(outside);
  {
    await using run = await videoRun(nodeEngine());
    expect(m.Circle().width).toBeCloseTo(2);
  }
  expect(() => m.Circle()).toThrow(outside);
});

test("a run inside a run of the same engine keeps the engine until the outer run closes", async () => {
  await using outer = await videoRun(nodeEngine());
  {
    await using inner = await videoRun(nodeEngine());
  }
  expect(m.Square().width).toBeCloseTo(2);
});

test("a run of a second engine while a run is open is a fault", async () => {
  await using run = await videoRun(nodeEngine());
  const other = Capabilities.create<EngineCapability>({
    getEngine: async () => ({ ...(await nodeEngine().getEngine()) }),
  });
  await expect(videoRun(other)).rejects.toThrow("a second engine");
});
