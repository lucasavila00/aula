// Test tasks of the worker pool (pool-node.test.ts): tasks with results that do not depend on the
// worker: typed arrays, an error, a task that puts a task on the pool, and the priority of the worker.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import os from "node:os";
import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { AulaError, type AssetsCapability, memoryStorage, type RunStorageCapability } from "aula-engine";
import { taskRef } from "aula-project";

import type { EnvCapability, ThreadCapability } from "../../../src/capabilities.ts";
import { getPoolMemoized } from "../../../src/pool-node.ts";
import { stillClock } from "../clock.ts";

/** A signal of `n` samples, and its sum: the same on any worker. */
export function signal(
  _worker: unknown,
  n: number,
): Promise<{ samples: Float32Array; bytes: Uint8Array; sum: number }> {
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = Math.sin(i * 0.01) * 0.5;
  const bytes = new Uint8Array(samples.buffer.slice(0, 16));
  return Promise.resolve({ samples, bytes, sum: samples.reduce((a, b) => a + b, 0) });
}

/** The priority (nice) of the thread that runs the task. */
export function priority(): Promise<number> {
  return Promise.resolve(os.getPriority(0));
}

/** Throws an error with this message. */
export function fail(_worker: unknown, message: string): Promise<never> {
  return Promise.reject(new Error(message));
}

/** Puts a task on a new pool, as a task must not: the code of the error. */
export async function nested(): Promise<string> {
  // The values of this task: the pool closes with them.
  await using runStorage = memoryStorage();
  const capabilities = Capabilities.create<
    AssetsCapability | EnvCapability | RunStorageCapability | LogCapability | ThreadCapability | ClockCapability
  >({
    assets: {
      packaged: () => Promise.reject(new Error("the task has no engine")),
      wasm: () => Promise.reject(new Error("the task has no engine")),
      hosted: async () => ({ _tag: "Left" as const, left: "the task has no engine" }),
    },
    runStorage,
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
    thread: (entry, options) => new Worker(entry, options),
    env: { variables: {}, temp: "", cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    clock: stillClock,
  });
  const pool = getPoolMemoized(capabilities);
  try {
    await pool.run(taskRef<typeof signal>(new URL(import.meta.url), "signal"), 1, {});
    return "no error";
  } catch (error: unknown) {
    return error instanceof AulaError ? (error.diagnostic.code ?? "no code") : String(error);
  }
}
