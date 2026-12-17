// The renderer (crates/aula-render, a WebAssembly component): the frames of a scene as PNG files,
// contact sheets, and the chapter videos of `aula export`. Each contact sheet and each chapter video
// is one task on the worker pool (render-task.ts), so that they render in parallel.

import type { Capabilities } from "@beff/diy";
import type { PoolCapability } from "aula-project";

import type { Clip, Pictures } from "./capabilities.ts";
import { nodeTask } from "./pool-node.ts";
import type * as task from "./render-task.ts";

/** The module of the render tasks: the source in a checkout, the compiled file in the npm package. */
const RENDER_TASK = new URL(import.meta.url.endsWith(".ts") ? "render-task.ts" : "render-task.js", import.meta.url);

const PICTURES = nodeTask<typeof task.pictures>(RENDER_TASK, "pictures");
const CLIP = nodeTask<typeof task.clip>(RENDER_TASK, "clip");

/** Writes the review pictures of one page of a chapter from its scene file, on the worker pool:
 * `<out>/<folder>/<name>.png` at the frame of each tile, and the contact sheet
 * `<out>/<folder>/<sheet>` that tiles them. Returns the sheet path. */
export function renderPictures(capabilities: Capabilities<PoolCapability>, job: Pictures): Promise<string> {
  return capabilities.pool.run(PICTURES, job, {});
}

/** Writes the frames of one chapter as an H.264 MP4 file with no audio, at the size and rate of
 * its job (`ffmpeg`), on the worker pool. */
export function renderClip(capabilities: Capabilities<PoolCapability>, job: Clip): Promise<void> {
  return capabilities.pool.run(CLIP, job, {});
}
