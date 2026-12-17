import { Capabilities } from "@beff/diy";
import { Lazy, type EngineCapability, type TexCapability } from "aula-engine";
import { requireTex } from "aula-engine/node";
import { expect, test } from "vitest";

import { m, videoRun } from "../src/index.ts";
import { nodeEngine } from "../src/node.ts";

test("the authoring API works only in an open aula run", async () => {
  const outside = "the authoring API (m.*) ran outside an aula run";
  expect(() => m.Circle()).toThrow(outside);
  {
    await using run = await videoRun(await nodeEngine());
    expect(m.Circle().width).toBeCloseTo(2);
  }
  expect(() => m.Circle()).toThrow(outside);
});

test("a run inside a run of the same engine keeps the engine until the outer run closes", async () => {
  await using outer = await videoRun(await nodeEngine());
  {
    await using inner = await videoRun(await nodeEngine());
  }
  expect(m.Square().width).toBeCloseTo(2);
});

test("a run of a second engine while a run is open is a fault", async () => {
  await using run = await videoRun(await nodeEngine());
  const other = Capabilities.create<EngineCapability | TexCapability>({
    getEngine: async () => ({ ...(await nodeEngine().getEngine()) }),
    tex: nodeEngine().tex,
  });
  await expect(videoRun(other)).rejects.toThrow("a second engine");
});

test("a run calls its tex only at a formula, and a sync tex makes MathJax one time", async () => {
  await using lazies = Lazy.scope();
  let makes = 0;
  let calls = 0;
  const made = lazies.sync(() => {
    makes += 1;
    return requireTex();
  });
  const counted = Capabilities.create<EngineCapability | TexCapability>({
    getEngine: nodeEngine().getEngine,
    tex: {
      sync: () => {
        calls += 1;
        return made();
      },
    },
  });
  await using run = await videoRun(counted);
  m.Circle();
  m.Text("no formula");
  expect({ makes, calls }).toEqual({ makes: 0, calls: 0 });
  for (const tex of ["x^2", "y_1", "\\frac{a}{b}"]) m.MathTex(tex);
  expect({ makes, calls }).toEqual({ makes: 1, calls: 3 });
});

test("a run awaits an async tex when it opens, and its formulas use that client", async () => {
  let loads = 0;
  const client = nodeEngine().tex;
  if (!("sync" in client)) throw new Error("the tex of nodeEngine is sync");
  const loaded = Capabilities.create<EngineCapability | TexCapability>({
    getEngine: nodeEngine().getEngine,
    tex: {
      async: () => {
        loads += 1;
        return Promise.resolve(client.sync());
      },
    },
  });
  await using run = await videoRun(loaded);
  expect(loads).toBe(1);
  expect(m.MathTex("x^2").width).toBeGreaterThan(0);
  expect(loads).toBe(1);
});
