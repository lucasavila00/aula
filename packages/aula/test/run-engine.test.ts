import { Capabilities } from "@beff/diy";
import { type AssetsCapability, type RunStorageCapability, Lazy, type TexCapability, memoryStorage } from "aula-engine";
import { requireTex } from "aula-engine/node";
import { expect, test } from "vitest";

import { m, videoRun } from "../src/index.ts";
import { pageEngine } from "aula-engine/test";

test("the authoring API works only in an open aula run", async () => {
  const outside = "the authoring API (m.*) ran outside an aula run";
  expect(() => m.Circle()).toThrow(outside);
  {
    await using _run = await videoRun(await pageEngine());
    expect(m.Circle().width).toBeCloseTo(2);
  }
  expect(() => m.Circle()).toThrow(outside);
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
  const other = Capabilities.create<AssetsCapability | RunStorageCapability | TexCapability>({ ...bag, runStorage });
  await expect(videoRun(other)).rejects.toThrow("a second engine");
});

test("a run calls its tex only at a formula, and a sync tex makes MathJax one time", async () => {
  const bag = await pageEngine();
  await using runStorage = memoryStorage();
  let calls = 0;
  const counted = Capabilities.create<AssetsCapability | RunStorageCapability | TexCapability>({
    ...bag,
    runStorage,
    tex: {
      sync: (capabilities) => {
        calls += 1;
        return requireTex(capabilities);
      },
    },
  });
  await using _run = await videoRun(counted);
  m.Circle();
  m.Text("no formula");
  expect(calls).toBe(0);
  for (const tex of ["x^2", "y_1", "\\frac{a}{b}"]) m.MathTex(tex);
  expect(calls).toBe(1);
});

test("a run awaits an async tex when it opens, and its formulas use that client", async () => {
  const bag = await pageEngine();
  await using runStorage = memoryStorage();
  let loads = 0;
  const loaded = Capabilities.create<AssetsCapability | RunStorageCapability | TexCapability>({
    ...bag,
    runStorage,
    tex: {
      async: (capabilities) => {
        loads += 1;
        return Promise.resolve(requireTex(capabilities));
      },
    },
  });
  await using _run = await videoRun(loaded);
  expect(loads).toBe(1);
  expect(m.MathTex("x^2").width).toBeGreaterThan(0);
  expect(loads).toBe(1);
});
