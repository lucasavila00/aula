// The renderer (crates/aula-render, a WebAssembly component): the frames of a scene as PNG files,
// contact sheets, and the chapter videos of `aula export`. Each contact sheet and each chapter video
// is one task on the worker pool (render-task.ts), so that they render in parallel.

import type { Capabilities } from "@beff/diy";
import type { PoolCapability } from "aula-project";

import type { RenderLike } from "./capabilities.ts";
import { nodeTask } from "./pool-node.ts";
import type * as task from "./render-task.ts";

/** The module of the render tasks: the source in a checkout, the compiled file in the npm package. */
const RENDER_TASK = new URL(import.meta.url.endsWith(".ts") ? "render-task.ts" : "render-task.js", import.meta.url);

const PICTURES = nodeTask<typeof task.pictures>(RENDER_TASK, "pictures");
const CLIP = nodeTask<typeof task.clip>(RENDER_TASK, "clip");
const CAPTIONS = nodeTask<typeof task.captions>(RENDER_TASK, "captions");

/** The renderer, on the worker pool. */
export function createRender(capabilities: Capabilities<PoolCapability>): RenderLike {
  return {
    pictures: (pictures) => capabilities.pool.run(PICTURES, pictures, {}),
    clip: (clip) => capabilities.pool.run(CLIP, clip, {}),
    captions: (job) => capabilities.pool.run(CAPTIONS, job, {}),
  };
}
