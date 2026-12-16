// Test tasks of the worker pool (pool-node.test.ts): tasks with results that do not depend on the
// worker: typed arrays, an error, a task that puts a task on the pool, and the priority of the worker.

import os from "node:os";
import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { AulaError } from "aula-engine";
import { type EngineCapability, type EngineModulesCapability, compileEngine } from "aula-engine/capability";
import { taskRef } from "aula-project";
import { runEngine } from "@beff/aula/run-engine";
import { readFile } from "node:fs/promises";

import type {
  FreeMemoryCapability,
  LogCapability,
  ThreadCapability,
  TimerCapability,
} from "../../../src/capabilities.ts";
import { nodePool, POOL_WORKER } from "../../../src/pool-node.ts";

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
  const capabilities = Capabilities.create<
    | EngineModulesCapability
    | EngineCapability
    | FreeMemoryCapability
    | LogCapability
    | ThreadCapability
    | TimerCapability
  >({
    getEngineModules: () => compileEngine((url) => readFile(url)),
    getEngine: () => Promise.resolve(runEngine()),
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
    thread: (entry, options) => new Worker(entry, options),
    freeMemory: () => Number.POSITIVE_INFINITY,
    timer: () => ({ [Symbol.dispose]: () => undefined }),
  });
  await using pool = nodePool(capabilities, 1, POOL_WORKER, undefined);
  try {
    await pool.run(taskRef<typeof signal>(new URL(import.meta.url), "signal"), 1, {});
    return "no error";
  } catch (error: unknown) {
    return error instanceof AulaError ? (error.diagnostic.code ?? "no code") : String(error);
  }
}
