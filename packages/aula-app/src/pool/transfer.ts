// The objects of a message that the browser transport of the worker pool moves with
// `postMessage`, in place of a copy: the one walker is `transferables` of
// @beff/aula-project/pool; this shell only names its result with the browser's `Transferable`.

import { transferables as walk } from "@beff/aula-project/pool";

/** The objects in `value` that a `postMessage` moves (see the core walker). */
export function transferables(value: unknown): Transferable[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the walker finds only ArrayBuffers, ports, canvases and bitmaps: each is Transferable
  return walk(value) as Transferable[];
}
