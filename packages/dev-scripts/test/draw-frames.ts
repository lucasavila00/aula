// The frames of a scene as `aula export` draws them, from the binary `frame` of crates/aula-bench. A test
// that uses it needs Rust (the Vitest tag `rust`).
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cargoEnv } from "../../aula-engine/scripts/cargo-env.ts";
import type { Bitmap } from "../../aula-cli/test/png.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Frame `frame` of the scene `scene` at `width`×`height` pixels. */
export function drawFrame(scene: Uint8Array, frame: number, width: number, height: number): Bitmap {
  using folder = mkdtempDisposableSync(path.join(tmpdir(), "aula-frame-"));
  const file = path.join(folder.path, "scene");
  writeFileSync(file, scene);
  const args = ["run", "--release", "--locked", "--quiet", "-p", "aula-bench", "--bin", "frame", "--"];
  const run = spawnSync("cargo", [...args, file, String(width), String(height), String(frame)], {
    cwd: ROOT,
    env: { ...process.env, ...cargoEnv(ROOT, process.env) },
    maxBuffer: width * height * 4 + 1024,
  });
  if (run.status !== 0)
    throw new Error(`the binary frame failed: ${run.stderr.toString("utf8")}`, { cause: run.error });
  return { width, height, rgba: new Uint8Array(run.stdout) };
}
