import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type HighlightCapability,
  type RunStorageCapability,
  Lazy,
  type TexCapability,
  texClientOf,
  memoryStorage,
} from "aula-engine";
import { texClient } from "aula-engine/mathjax";
import { expect, test } from "vitest";

import { m, videoRun } from "../src/index.ts";
import { pageEngine } from "aula-engine/test";

test("the authoring API works only in an open aula run", async () => {
  const outside = "the authoring API (m.*) ran outside an aula run";
  expect(() => m.Circle()).toThrow(outside);
  expect(() => m.theme.narration.narrator).toThrow(outside);
  {
    await using _run = await videoRun(await pageEngine());
    expect(m.Circle().width).toBeCloseTo(2);
    expect(m.theme.narration.narrator).toBe("aula/george");
  }
  expect(() => m.Circle()).toThrow(outside);
  expect(() => m.theme.narration.narrator).toThrow(outside);
});

test("a run inside a run of the same engine keeps the engine until the outer run closes", async () => {
  await using _outer = await videoRun(await pageEngine());
  {
    await using _inner = await videoRun(await pageEngine());
  }
  expect(m.Square().width).toBeCloseTo(2);
});

test("a run of a second engine while a run is open is a fault", async () => {
  const bag = await pageEngine();
  await using _run = await videoRun(bag);
  await using _lazies = Lazy.scope();
  await using runStorage = memoryStorage();
  const other = Capabilities.create<AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability>({
    ...bag,
    runStorage,
  });
  await expect(videoRun(other)).rejects.toThrow("a second engine");
});

test("a run loads MathJax at its first formula, one time", async () => {
  const bag = await pageEngine();
  await using runStorage = memoryStorage();
  let loads = 0;
  const counted = Capabilities.create<AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability>({
    ...bag,
    runStorage,
    tex: (capabilities) => {
      loads += 1;
      return texClientOf(capabilities, texClient());
    },
  });
  await using _run = await videoRun(counted);
  expect(m.Text("no formula").width).toBeGreaterThan(0);
  expect(loads).toBe(0);
  for (const tex of ["x^2", "y_1"]) expect(m.MathTex(tex).width).toBeGreaterThan(0);
  expect(loads).toBe(1);
});
