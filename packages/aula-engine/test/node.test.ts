import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

/** Runs `body` in a new Node process, after the load of the engine, and gives the JSON that it
 * prints. `mathjax()` is true when the process has loaded the module of MathJax. A worker of
 * Vitest keeps its modules from file to file, so only a new process shows the first formula. */
function inNode(body: string): unknown {
  const script = `
    import { createRequire } from "node:module";
    import { readFile } from "node:fs/promises";
    import { getEngineMemoized, openRun, once, memoryStorage } from ${JSON.stringify(`${SRC}/index.ts`)};
    import { packagedFiles, requireTex } from ${JSON.stringify(`${SRC}/node.ts`)};
    const mathjax = () =>
      Object.keys(createRequire(${JSON.stringify(`${SRC}/`)}).cache).some((file) => file.endsWith("tex-mathjax.ts"));
    const runStorage = memoryStorage();
    const bag = { assets: packagedFiles((url) => readFile(url)), runStorage };
    const engine = await getEngineMemoized(bag);
    await using run = await openRun({ ...bag, tex: { sync: requireTex } }, engine);
    const tex = () => once(bag, "tex", requireTex);
    ${body}
  `;
  const run = spawnSync("node", ["--input-type=module", "-e", script], { encoding: "utf8" });
  expect(run.stderr).toBe("");
  const printed: unknown = JSON.parse(run.stdout);
  return printed;
}

test(
  "with requireTex kept in runStorage, the first formula loads MathJax, and not the code before it",
  { timeout: 30_000 },
  () => {
    expect(
      inNode(`
      const before = mathjax();
      const parts = tex().texGlyphs("MathTex", ["x^2", "y"], [" ", ""], 48).length;
      console.log(JSON.stringify({ before, parts, after: mathjax() }));
    `),
    ).toEqual({ before: false, parts: 2, after: true });
  },
);
