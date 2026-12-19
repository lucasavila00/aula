import { spawnSync } from "node:child_process";
import { existsSync, mkdtempDisposableSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

// #861: a transform of a group of many objects into a path of many points stored the outline of
// each object on each frame of the move, and the preview stopped with a wasm trap. The fixture
// changes 301 lines into one polyline of 600 points over 6 s, then the same lines into 257 lines.
// fixtures/large-morph/preview.ts runs `aula preview` on it in a process of its own.
const script = fileURLToPath(new URL("fixtures/large-morph/preview.ts", import.meta.url));

test("preview of 301 lines that become a polyline of 600 points writes its sheets", { timeout: 600_000 }, () => {
  using workFolder = mkdtempDisposableSync(path.join(os.tmpdir(), "aula-large-morph-"));
  const work = workFolder.path;
  const run = spawnSync("node", [script, work], { encoding: "utf8" });
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- preview.ts printed this JSON in this run
  const result = JSON.parse(run.stdout) as { ok: boolean; out: string[]; maxRss: number };
  expect(result.ok).toBe(true);
  const chapters = result.out.filter((line) => line.includes(": "));
  expect(chapters.length).toBeGreaterThan(0);
  const missing: string[] = [];
  for (const line of chapters) {
    const [folder = "", rest = ""] = line.split(": ");
    for (const item of rest.split(", ")) {
      const [category = "", name = ""] = item.split("/");
      const range = /^sheet-(\d+)\.\.(\d+)\.png$/.exec(name);
      if (range == null) {
        const file = path.join(folder, category, name);
        if (!existsSync(file)) missing.push(file);
        continue;
      }
      const from = Number(range[1]);
      const to = Number(range[2]);
      for (let i = from; i <= to; i++) {
        const file = path.join(folder, category, `sheet-${String(i).padStart(2, "0")}.png`);
        if (!existsSync(file)) missing.push(file);
      }
    }
  }
  expect(missing).toEqual([]);
  console.log(`large-morph: preview peak memory ${(result.maxRss / 2 ** 20).toFixed(0)} MB`);
});
