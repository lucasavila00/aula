// The sampler of a scene: `using` frees it at the end of the scope, also after an error.
import { expect, test } from "vitest";

import { m } from "./index.ts";
import { renderScene } from "./run.ts";
import { loadSampler, type SceneSampler } from "./sampler.ts";

test("an error in the scope of a sampler frees the sampler", async () => {
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  });
  const module = await loadSampler();
  let kept: SceneSampler | undefined;
  const sample = (): void => {
    using sampler = module.load(run.scene);
    kept = sampler;
    expect(sampler.frame(0, 0).length).toBeGreaterThan(0);
    throw new Error("the paint stopped");
  };
  expect(sample).toThrow("the paint stopped");
  // The module has no sampler for the handle now: a use of it stops the module (a Rust panic).
  expect(() => kept?.frame(0, 0)).toThrow("unreachable");
});
