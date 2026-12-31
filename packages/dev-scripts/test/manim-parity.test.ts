// Manim CE against renderScene. Off unless AULA_MANIM_PARITY=1: rendering every case in
// Manim is too slow for CI. `.github/workflows/manim.yml` runs it by hand.
//
// Needs Manim CE on AULA_MANIM_PYTHON (a uv venv). On this Mac, pycairo links only when
// DEVELOPER_DIR points at Xcode. The script writes JSON, and with a second argument the PNGs.

import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { aulaPixels, aulaReport, bitmapMiss, misses, pixelMiss, type ParityReport } from "./manim-parity.ts";
import type { Bitmap } from "@beff/aula-cli/test/png";
import { videoRun } from "@beff/aula/commands";
import { pageEngine } from "aula-engine/test";

const script = fileURLToPath(new URL("manim_parity.py", import.meta.url));

function isReport(value: unknown): value is ParityReport {
  if (typeof value !== "object" || value == null) return false;
  return "stills" in value && "anims" in value && "boxes" in value && "rates" in value && "helpers" in value;
}

function manimReport(pixels: string | undefined | null): ParityReport {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), "aula-manim-"));
  const json = path.join(dir.path, "manim.json");
  const python = process.env["AULA_MANIM_PYTHON"] ?? "python3";
  const args = ["run", "--python", python, script, json];
  if (pixels != null) args.push(pixels);
  const env = { ...process.env };
  if (env["DEVELOPER_DIR"] == null && process.platform === "darwin") {
    env["DEVELOPER_DIR"] = "/Applications/Xcode.app/Contents/Developer";
  }
  const run = spawnSync("uv", args, { env, encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout || "manim parity dump failed");
  const parsed: unknown = JSON.parse(readFileSync(json, "utf8"));
  if (!isReport(parsed)) throw new Error("manim parity dump is not a report");
  return parsed;
}

// Off unless AULA_MANIM_PARITY=1. CI does not set it. `.github/workflows/manim.yml` runs this by hand.
test.skipIf(process.env["AULA_MANIM_PARITY"] !== "1")(
  "traces, boxes, rates and pixels match Manim CE",
  { timeout: 600_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    const pixels = path.join(tmpdir(), "aula-manim-pixels");
    const manim = manimReport(pixels);
    expect(misses(aulaReport(), manim)).toEqual([]);
    const aula = aulaPixels();
    const files = readdirSync(path.join(pixels, "images"));
    const found: string[] = [];
    for (const [name, png] of Object.entries(aula)) {
      const file = files.find((item) => item.startsWith(`${name}_`));
      if (file == null) {
        found.push(`${name}: no Manim PNG`);
        continue;
      }
      const diff = pixelMiss(png, readFileSync(path.join(pixels, "images", file)));
      if (diff.count > 0) found.push(`${name}: ${String(diff.count)} pixels, worst ${String(diff.worst)}`);
    }
    expect(found).toEqual([]);
  },
);

/** A `width`×`height` grey image, with `grey(x, y)` in each colour channel and alpha 255. */
function image(width: number, height: number, grey: (x: number, y: number) => number): Bitmap {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const v = grey(i % width, Math.floor(i / width));
    rgba.set([v, v, v, 255], i * 4);
  }
  return { width, height, rgba };
}

test("a pixel counts once, with a limit of 12 inside and 20 on an antialiased edge", async () => {
  await using _run = await videoRun(await pageEngine());
  // Manim: black, with a white column at x = 3. The pixels at x = 2, 3, 4 are on its edge.
  const manim = image(6, 6, (x) => (x === 3 ? 255 : 0));
  const aula = image(6, 6, (x, y) => {
    if (y === 0 && x === 0) return 13; // inside, 13: past 12
    if (y === 1 && x === 2) return 20; // edge, 20: within
    if (y === 2 && x === 3) return 234; // edge, 21: past 20
    if (y === 3 && x === 4) return 15; // edge, 15: within
    return x === 3 ? 255 : 0;
  });
  // All 3 colour channels of a pixel are past, but the pixel counts once.
  expect(bitmapMiss(aula, manim)).toEqual({ worst: 21, count: 2 });
  expect(bitmapMiss(manim, manim)).toEqual({ worst: 0, count: 0 });
});

test("aulaReport records 60 frames for every 1 s animation and stills have leaves", async () => {
  await using _run = await videoRun(await pageEngine());
  const report = aulaReport();
  expect(Object.keys(report.stills).length).toBeGreaterThan(0);
  expect(misses({ ...report, stills: {} }, { ...report, stills: {} })).toEqual([]);
  const wrong = Object.entries(report.anims)
    .filter(([, frames]) => !Array.isArray(frames) || frames.length !== 60)
    .map(([name]) => name);
  expect(wrong).toEqual([]);
});
