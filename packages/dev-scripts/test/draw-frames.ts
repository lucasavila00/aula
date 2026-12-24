// The frames of a scene as `aula export` draws them, from the binary `frame` of crates/aula-bench. A test
// that uses it needs Rust (the Vitest tag `rust`). `pnpm test rust` builds the same binary: the build is the one
// of the Rust tests.
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Bitmap } from "../../aula-cli/test/png.ts";
import { TARGET_ARGS } from "../program-target.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Frame `frame` of the scene `scene` at `width`×`height` pixels. */
export function drawFrame(scene: Uint8Array, frame: number, width: number, height: number): Bitmap {
  using folder = mkdtempDisposableSync(path.join(tmpdir(), "aula-frame-"));
  const file = path.join(folder.path, "scene");
  writeFileSync(file, scene);
  const args = ["run", "--locked", "--quiet", "-p", "aula-bench", "--bin", "frame", ...TARGET_ARGS, "--"];
  const run = spawnSync("cargo", [...args, file, String(width), String(height), String(frame)], {
    cwd: ROOT,
    maxBuffer: width * height * 4 + 1024,
  });
  if (run.status !== 0)
    throw new Error(`the binary frame failed: ${run.stderr.toString("utf8")}`, { cause: run.error });
  return { width, height, rgba: new Uint8Array(run.stdout) };
}
