// Where there is no JSPI (Node 24 without its flag, Firefox, Safari), the engine loads as fast
// as where there is. jco's bindings once tested JSPI once for each export of the engine, and
// each failed test cost about 25 ms: 5 s for the load.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

import { expect, test } from "vitest";

const LOAD = pathToFileURL(new URL("./load.ts", import.meta.url).pathname).href;

test("the engine loads in less than 2 s where there is no JSPI", () => {
  // A new process: this one has loaded the engine already (vitest.config.ts).
  const script = `
    delete WebAssembly.promising;
    const { loadEngine } = await import(${JSON.stringify(LOAD)});
    const start = performance.now();
    await loadEngine();
    console.log(JSON.stringify({ jspi: typeof WebAssembly.promising, ms: performance.now() - start }));`;
  const run = spawnSync("node", ["--input-type=module", "--eval", script], { encoding: "utf8" });
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
  const result: unknown = JSON.parse(run.stdout);
  expect(result).toMatchObject({ jspi: "undefined", ms: expect.any(Number) });
  const ms = typeof result === "object" && result !== null && "ms" in result ? result.ms : undefined;
  expect(ms).toBeLessThan(2000);
});
