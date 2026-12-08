import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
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
  const work = mkdtempSync(path.join(os.tmpdir(), "aula-large-morph-"));
  try {
    const run = spawnSync("node", [script, work], { encoding: "utf8" });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- preview.ts printed this JSON in this run
    const result = JSON.parse(run.stdout) as { ok: boolean; out: string[]; maxRss: number };
    expect(result.ok).toBe(true);
    const sheets = result.out.filter((line) => line.endsWith(".png"));
    expect(sheets.length).toBeGreaterThan(0);
    for (const sheet of sheets) expect(existsSync(sheet)).toBe(true);
    console.log(`large-morph: preview peak memory ${(result.maxRss / 2 ** 20).toFixed(0)} MB`);
    expect(result.maxRss).toBeLessThan(1024 ** 3);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
