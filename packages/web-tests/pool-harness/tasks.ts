// Test tasks of the browser transport of the worker pool (tests/pool.spec.ts), in the worker of
// the harness (worker.ts): a result with a typed array, a task that puts a task on the pool, as a
// task must not, and tasks whose worker dies.

import { AulaError } from "aula-engine";
import { browserPool } from "../../aula-player/src/pool/pool-browser.ts";

/** A signal of `n` samples: the same on any worker. */
export function signal(_worker: unknown, n: number): Promise<{ samples: Float32Array }> {
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = Math.sin(i * 0.01) * 0.5;
  return Promise.resolve({ samples });
}

/** Puts a task on a new pool in this worker: the code of the error. */
export async function nested(): Promise<string> {
  const pool = browserPool({
    worker: () => {
      throw new Error("a task started a worker");
    },
    script: "",
    size: 1,
    shared: {},
    crashed: () => undefined,
    log: () => undefined,
  });
  try {
    await pool.run({ module: "tasks", name: "signal" }, 1, {});
    return "no error";
  } catch (error: unknown) {
    return error instanceof AulaError ? (error.diagnostic.code ?? "no code") : String(error);
  }
}

/** Its worker dies: an error that no code handles, and the task never answers. */
export function die(): Promise<never> {
  setTimeout(() => {
    throw new Error("the worker broke");
  }, 0);
  return new Promise(() => undefined);
}

/** Its worker dies of an error with a cause, which has a cause of its own. */
export function dieWithCause(): Promise<never> {
  setTimeout(() => {
    const first = new Error("the disk is full");
    throw new Error("the worker broke", { cause: new Error("the file did not save", { cause: first }) });
  }, 0);
  return new Promise(() => undefined);
}
