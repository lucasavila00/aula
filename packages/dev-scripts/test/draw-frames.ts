// The frames of a scene as `aula export` draws them, from the binary `frame` of crates/aula-bench (feature
// `test-support`). A test that uses it needs Rust (the Vitest tag `rust`).
import { spawnSync } from "node:child_process";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { SceneFile } from "aula-engine";

import type { Bitmap } from "@beff/aula-cli/test/png";
import { PROGRAM_TARGET } from "@beff/aula-cli/program-file";

import { RUST_TESTS } from "../program-target.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Builds the binary, if it is not there yet, and gives its path. */
function builtFrame(): string {
  // The build of `pnpm test rust`, so that no crate compiles again: the binary comes with the test `alloc_peak`.
  const args = [...RUST_TESTS, "--quiet", "--test", "alloc_peak", "--no-run"];
  const build = spawnSync("cargo", args, { cwd: ROOT, encoding: "utf8" });
  if (build.status !== 0)
    throw new Error(`the build of the binary frame failed: ${build.stderr}`, { cause: build.error });
  return path.join(ROOT, "target", PROGRAM_TARGET, "debug/frame");
}

/** Frame `frame` of the scene `scene` at `width`×`height` pixels. */
export function drawFrame(scene: SceneFile, frame: number, width: number, height: number): Bitmap {
  using folder = mkdtempDisposableSync(path.join(tmpdir(), "aula-frame-"));
  const file = path.join(folder.path, "scene");
  writeFileSync(file, scene.bytes);
  for (const picture of scene.pictures) writeFileSync(path.join(folder.path, picture.name), picture.bytes);
  const run = spawnSync(builtFrame(), [file, String(width), String(height), String(frame)], {
    maxBuffer: width * height * 4 + 1024,
  });
  if (run.status !== 0)
    throw new Error(`the binary frame failed: ${run.stderr.toString("utf8")}`, { cause: run.error });
  return { width, height, rgba: new Uint8Array(run.stdout) };
}
