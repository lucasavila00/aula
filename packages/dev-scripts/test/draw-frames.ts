// The frames of a scene as `aula export` draws them, from the binary `frame` of crates/aula-bench. A test
// that uses it needs Rust (the Vitest tag `rust`).
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Bitmap } from "../../aula-cli/test/png.ts";
import { PROGRAM_TARGET, TARGET_ARGS } from "../program-target.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

let binary: string | null = null;

/** Builds the binary one time for this file, and gives its path. */
function builtFrame(): string {
  // The build of `pnpm test rust`, so that no crate compiles again: the binary comes with the test `alloc_peak`.
  const args = ["test", "--workspace", "--locked", "--quiet", ...TARGET_ARGS, "--test", "alloc_peak", "--no-run"];
  const build = spawnSync("cargo", args, { cwd: ROOT, encoding: "utf8" });
  if (build.status !== 0)
    throw new Error(`the build of the binary frame failed: ${build.stderr}`, { cause: build.error });
  return path.join(ROOT, "target", PROGRAM_TARGET, "debug/frame");
}

/** Frame `frame` of the scene `scene` at `width`×`height` pixels. */
export function drawFrame(scene: Uint8Array, frame: number, width: number, height: number): Bitmap {
  using folder = mkdtempDisposableSync(path.join(tmpdir(), "aula-frame-"));
  const file = path.join(folder.path, "scene");
  writeFileSync(file, scene);
  binary ??= builtFrame();
  const run = spawnSync(binary, [file, String(width), String(height), String(frame)], {
    maxBuffer: width * height * 4 + 1024,
  });
  if (run.status !== 0)
    throw new Error(`the binary frame failed: ${run.stderr.toString("utf8")}`, { cause: run.error });
  return { width, height, rgba: new Uint8Array(run.stdout) };
}
