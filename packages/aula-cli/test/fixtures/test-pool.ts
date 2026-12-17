// The worker pool of a test: a pool of the CLI's Node transport (pool-node.ts) that closes when the
// test ends, and the renderer on it. The workers are threads of this process.

import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import type { Pool, PoolCapability } from "aula-project";
import { onTestFinished } from "vitest";
import type { EngineCapability, EngineModulesCapability } from "aula-engine";
import { compileEngine } from "aula-engine/capability";
import { readFile } from "node:fs/promises";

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
import { nodeEngine } from "@beff/aula/node";

/** A pool of `size` workers that closes at the end of the test. The lines of the workers' output
 * go to `err`. */
export function testPool(size: number, err: (line: string) => void): Pool {
  const capabilities = Capabilities.create<
    | EngineModulesCapability
    | EngineCapability
    | FreeMemoryCapability
    | LogCapability
    | ThreadCapability
    | TimerCapability
  >({
    getEngineModules: () => compileEngine((url) => readFile(url)),
    getEngine: nodeEngine().getEngine,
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
