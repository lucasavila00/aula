// The worker pool of a test: a pool of the CLI's Node transport (pool-node.ts) that closes when the
// test ends, and the renderer on it. The workers get this process's environment (PATH for ffmpeg).

import { spawn } from "node:child_process";
import os from "node:os";

import { Capabilities } from "@beff/diy";
import type { Pool, PoolCapability } from "@beff/aula-project/pool";
import { onTestFinished } from "vitest";

import type { EnvCapability, LogCapability, RenderLike, SpawnCapability } from "../capabilities.ts";
import { nodePool } from "../pool-node.ts";
import { createRender } from "../render.ts";

/** A pool of `size` workers that closes at the end of the test. The lines of the workers' stderr
 * go to `err`. */
export function testPool(size = 2, err: (line: string) => void = () => undefined): Pool {
  const capabilities = Capabilities.create<EnvCapability | LogCapability | SpawnCapability>({
    env: { variables: process.env, temp: os.tmpdir(), parallelism: size },
    log: { out: () => undefined, write: () => undefined, err },
    spawn,
  });
  const pool = nodePool(capabilities, process.execPath, size);
  onTestFinished(() => pool.close());
  return pool;
}

/** The renderer on a test pool. */
export function testRender(size = 2): RenderLike {
  return createRender(Capabilities.create<PoolCapability>({ pool: testPool(size) }));
}
