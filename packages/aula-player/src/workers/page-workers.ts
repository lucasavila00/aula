// The workers of the page, each made from the bag of the page on its first use: the paint worker
// (paint-worker.ts: the files of the videos and the pictures) with the bitmap worker (bitmap-worker.ts). src/voice.ts starts the
// voice worker of a page whose browser speaks. An error in one stops the app: it goes to the page's handler.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";
import { type ClockCapability, SAMPLER } from "aula-engine/capability";
import { type Crash, CrashError } from "aula-ui/crash";

import type { PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";
import { type WorkerCalls, workerCalls } from "./calls.ts";
import type { BitmapFunctions } from "./bitmap-worker.ts";
import type { PaintFunctions } from "./paint-worker.ts";

const crashed = (crash: Crash): never => {
  throw new CrashError(crash);
};

/** The workers of the page that run, for `stopWorkers`. */
export const getRunningMemoized = (
  capabilities: Capabilities<RunStorageCapability>,
): Pick<WorkerCalls<never>, "stop">[] => once(capabilities, "workers", () => []);

/** The paint worker of the page, and the bitmap worker that works for it: each has one end of a channel. The page compiles
 * the sampler for the two, because the head of the page asks for its file. */
export const getPaintWorkerMemoized = (
  capabilities: Capabilities<
    ClockCapability | PageAssetsCapability | PageCapability | RunStorageCapability | ThreadCapability
  >,
): WorkerCalls<PaintFunctions> =>
  once(capabilities, "paint-worker", () => {
    const { start, paint, bitmap } = capabilities.thread;
    const { after } = capabilities.clock;
    const worker = workerCalls<PaintFunctions>(start(paint, "aula-paint"), paint.href, after, crashed);
    const bitmaps = workerCalls<BitmapFunctions>(start(bitmap, "aula-bitmaps"), bitmap.href, after, crashed);
    getRunningMemoized(capabilities).push(worker, bitmaps);
    const { port1, port2 } = capabilities.page.channel();
    void worker.call("link", port1);
    void bitmaps.call("link", port2);
    void capabilities.assets.wasm(SAMPLER).then((module) => {
      worker.module(module);
      bitmaps.module(module);
    });
    return worker;
  });

/** Stops the workers: an error stopped the app. */
export function stopWorkers(capabilities: Capabilities<RunStorageCapability>): void {
  for (const worker of getRunningMemoized(capabilities)) worker.stop();
}
