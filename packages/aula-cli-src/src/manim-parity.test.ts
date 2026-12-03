// Manim CE against renderScene. Off unless AULA_MANIM_PARITY=1: rendering every case in
// Manim is too slow for CI. `.github/workflows/manim.yml` runs it by hand.
//
// Needs Manim CE on AULA_MANIM_PYTHON (a uv venv). On this Mac, pycairo links only when
// DEVELOPER_DIR points at Xcode. The script writes JSON, and with a second argument the PNGs.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { aulaPixels, aulaReport, misses, pixelMiss, type ParityReport } from "./manim-parity.ts";

const script = fileURLToPath(new URL("./manim_parity.py", import.meta.url));

function isReport(value: unknown): value is ParityReport {
  if (typeof value !== "object" || value === null) return false;
  return "stills" in value && "anims" in value && "boxes" in value && "rates" in value && "helpers" in value;
}

function manimReport(pixels: string | undefined): ParityReport {
  const dir = mkdtempSync(path.join(tmpdir(), "aula-manim-"));
  const json = path.join(dir, "manim.json");
  const python = process.env["AULA_MANIM_PYTHON"] ?? "python3";
  const args = ["run", "--python", python, script, json];
  if (pixels !== undefined) args.push(pixels);
  const env = { ...process.env };
  if (env["DEVELOPER_DIR"] === undefined && process.platform === "darwin") {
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
  () => {
    const pixels = path.join(tmpdir(), "aula-manim-pixels");
    const manim = manimReport(pixels);
    expect(misses(aulaReport(), manim)).toEqual([]);
    const aula = aulaPixels();
    const files = readdirSync(path.join(pixels, "images"));
    const found: string[] = [];
    for (const [name, png] of Object.entries(aula)) {
      const file = files.find((item) => item.startsWith(`${name}_`));
      if (file === undefined) {
        found.push(`${name}: no Manim PNG`);
        continue;
      }
      const diff = pixelMiss(png, readFileSync(path.join(pixels, "images", file)));
      if (diff.count > 0) found.push(`${name}: ${String(diff.count)} pixels, worst ${String(diff.worst)}`);
    }
    expect(found).toEqual([]);
  },
);
