// The renderer (crates/aula-render, a WebAssembly component): the frames of a scene as PNG files, contact
// sheets, and the chapter videos of `aula export`. Each chapter job runs in its own
// `node render-child.ts` process, so that chapters render in parallel.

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
  // Runs one job to completion: its stdout, or its one-line error.
  const job = async (kind: string, value: { scene: string }): Promise<string> => {
    const ran = await run(capabilities, node, [CHILD, kind, JSON.stringify(value)]);
    if (ran.code !== 0) throw new Error(ran.stderr.trim() || `render ${value.scene} failed (${status(ran)})`);
    return ran.stdout;
  };
  return {
    async pictures(pictures) {
      return (await job("pictures", pictures)).split("\n").filter(Boolean);
    },
    async clip(clip) {
      await job("clip", clip);
    },
  };
}
