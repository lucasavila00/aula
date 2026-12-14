// The worker pool of a test: a pool of the CLI's Node transport (pool-node.ts) that closes when the
// test ends, and the renderer on it. The workers are threads of this process.

import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import type { Pool, PoolCapability } from "@beff/aula-video/pool";
import { onTestFinished } from "vitest";

import type {
  FreeMemoryCapability,
  LogCapability,
  RenderLike,
  ThreadCapability,
  TimerCapability,
} from "../../src/capabilities.ts";
import { silentLog } from "./capabilities.ts";
import { nodePool, POOL_WORKER } from "../../src/pool-node.ts";
import { createRender } from "../../src/render.ts";

/** A pool of `size` workers that closes at the end of the test. The lines of the workers' output
 * go to `err`. */
export function testPool(size: number, err: (line: string) => void): Pool {
  const capabilities = Capabilities.create<FreeMemoryCapability | LogCapability | ThreadCapability | TimerCapability>({
    log: { ...silentLog, err },
    thread: (entry, options) => new Worker(entry, options),
    freeMemory: () => Number.POSITIVE_INFINITY,
    timer: () => ({ [Symbol.dispose]: () => undefined }),
  });
  const pool = nodePool(capabilities, size, POOL_WORKER, undefined);
  onTestFinished(() => pool.close());
  return pool;
}

/** The renderer on a test pool. */
export function testRender(size: number): RenderLike {
  return createRender(Capabilities.create<PoolCapability>({ pool: testPool(size, () => undefined) }));
}
