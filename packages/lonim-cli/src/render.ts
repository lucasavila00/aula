// The renderer (crates/lonim-render, a WebAssembly component): Lottie to MP4 and contact sheets.
// Each job runs in its own `node render-child.ts` process, so that chapters render in parallel.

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
  const job = async (args: readonly (string | number)[]): Promise<string> => {
    const ran = await run(capabilities, node, [CHILD, ...args.map(String)]);
    if (ran.code !== 0) throw new Error(ran.stderr.trim() || `render ${String(args[0])} failed (${status(ran)})`);
    return ran.stdout;
  };
  return {
    async video(lottiePath, out, fps, [from, to]) {
      await job(["video", lottiePath, out, fps, from, to]);
    },
    async sheets(paths, folder, cols, rows) {
      if (paths.length === 0) return [];
      const out = await job(["sheet", cols, rows, folder, ...paths]);
      return out.split("\n").filter(Boolean);
    },
  };
}
