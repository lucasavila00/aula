// The renderer (crates/aula-render, a WebAssembly component): Lottie frames as PNG files, and
// contact sheets. Each chapter job runs in its own `node render-child.ts` process, so that
// chapters render in parallel.

import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import type { RenderLike, SpawnCapability } from "./capabilities.ts";
import { run, status } from "./process.ts";

/** The child entry: the source in a checkout, the compiled file in the npm package. */
const CHILD = fileURLToPath(
  new URL(import.meta.url.endsWith(".ts") ? "render-child.ts" : "render-child.js", import.meta.url),
);

/** The renderer, run by the Node binary `node`. */
export function createRender(capabilities: Capabilities<SpawnCapability>, node: string): RenderLike {
  return {
    async pictures(job) {
      const ran = await run(capabilities, node, [CHILD, JSON.stringify(job)]);
      if (ran.code !== 0) throw new Error(ran.stderr.trim() || `render ${job.lottie} failed (${status(ran)})`);
      return ran.stdout.split("\n").filter(Boolean);
    },
  };
}
