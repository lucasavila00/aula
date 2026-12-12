// The Node transport of the worker pool (`@beff/aula-video/pool`): each worker is a worker
// thread (`pool-worker.ts`) that lives for many tasks. The messages are posted (structured clone;
// the samples of a cue are transferred, not copied). Threads, not processes: the threads of one
// process share the compiled code of WebAssembly, so a second worker costs about 100 MB, not 320 MB,
// and the compiled core modules of the engine are posted to each thread (`engineModules`).
// `terminate()` ends a thread and frees its WebAssembly memory, so a worker whose memory is high
// after a task is still stopped and replaced (`MEMORY_CAP`). The output of a thread goes to the
// log, and its last lines are in the error of a worker that does not start.

import { type Worker, type WorkerOptions, workerData } from "node:worker_threads";

import type { Capabilities } from "@beff/diy";
import { engineModules } from "@beff/aula-core/run";
import { createPool, type Pool, type TaskRef, taskRef, type WorkerMessage } from "@beff/aula-video/pool";

import type {
  FreeMemoryCapability,
  LogCapability,
  TaskCapabilities,
  ThreadCapability,
  TimerCapability,
} from "./capabilities.ts";

/** The worker entry (source in a checkout, compiled file in the npm package). */
const POOL_WORKER = new URL(import.meta.url.endsWith(".ts") ? "pool-worker.ts" : "pool-worker.js", import.meta.url);

/** The key of `workerData` that marks a worker of the pool: `run` in it throws `task-in-task`. */
const POOL_WORKER_MARK = "aulaPoolWorker";

/** Stop a worker after a task when its memory (its V8 heap and its external memory, with its
 * WebAssembly memory) is at or above this many bytes (1 GiB). One worker with the engine and
 * aula-voice holds about 300 MB. */
const MEMORY_CAP = 1024 * 1024 * 1024;

/** The memory of one worker at its peak, in bytes, for the size of the pool (`poolSize`) and before
 * each worker starts (`memoryHolds`): in `aula export` of examples/bank-funding-and-solvency, 8
 * worker threads that narrate and render added about 3.0 GB to the process, about 380 MB each.
 * The estimate is 512 MB, above that, so that a burst of starts stays in the memory (#1221). */
export const WORKER_MEMORY = 512 * 1024 * 1024;

/** The priority of aula's threads (#1221): nice 10, below the desktop and the other programs. */
export const LOW_PRIORITY = 10;

/** The cores of the machine in `/proc/cpuinfo` (Linux): the distinct pairs of `physical id` and
 * `core id`. Undefined when the text has no core ids (another system, or a CPU that does not list
 * them). */
export function physicalCores(cpuinfo: string): number | undefined {
  const cores = new Set<string>();
  let chip = "0";
  for (const line of cpuinfo.split("\n")) {
    const [key = "", value = ""] = line.split(":").map((part) => part.trim());
    if (key === "processor") chip = "0";
    if (key === "physical id") chip = value;
    if (key === "core id") cores.add(`${chip}:${value}`);
  }
  return cores.size === 0 ? undefined : cores.size;
}

/** The last lines of the output of a worker that did not start, in its error. */
const STDERR_LINES = 20;

/** A task of a Node worker: the function `F` (`typeof module.name`), exported as `name` by the
 * module at `module`. `F` takes at most `TaskCapabilities`, and its argument: a function that needs
 * the pool or `spawn` is not a task, and this does not type-check. */
export function nodeTask<F extends (capabilities: TaskCapabilities, arg: never) => unknown>(
  module: URL,
  name: string,
): TaskRef<Parameters<F>[1], Awaited<ReturnType<F>>> {
  return taskRef<F>(module, name);
}

/** True when `value` is a message of a worker. */
function isWorkerMessage(value: unknown): value is WorkerMessage {
  if (typeof value !== "object" || value === null) return false;
  const kind: unknown = Reflect.get(value, "kind");
  if (kind === "ready") return true;
  const id: unknown = Reflect.get(value, "id");
  const memory: unknown = Reflect.get(value, "memory");
  if (typeof id !== "number" || typeof memory !== "number") return false;
  if (kind === "fail") return typeof Reflect.get(value, "message") === "string";
  return kind === "result";
}

/** True in a worker thread of the pool: its `workerData` has `POOL_WORKER_MARK`. */
function isPoolWorker(data: unknown): boolean {
  return typeof data === "object" && data !== null && Reflect.get(data, POOL_WORKER_MARK) === true;
}

/** The pool of this process: at most `size` worker threads (`poolSize` in the CLI), each one only
 * when the free memory holds it now (`memoryHolds` of the pool). In a worker thread, its `run` throws
 * `task-in-task`. `entry` is the worker entry (a test passes its own). With `cores` (the count `size`
 * was sized from), the first worker that starts writes one line to `log.err` with both numbers. */
export function nodePool(
  capabilities: Capabilities<FreeMemoryCapability | LogCapability | ThreadCapability | TimerCapability>,
  size: number,
  entry: URL = POOL_WORKER,
  cores?: number,
): Pool {
  return createPool(
    {
      start(listener) {
        const options: WorkerOptions = {
          workerData: { [POOL_WORKER_MARK]: true, engine: engineModules() },
          stdout: true,
          stderr: true,
        };
        const worker: Worker = capabilities.thread(entry, options);
        const output: string[] = [];
        const lines = (chunk: Buffer | string): void => {
          for (const line of String(chunk).split("\n")) {
            if (line === "") continue;
            capabilities.log.err(line);
            output.push(line);
            if (output.length > STDERR_LINES) output.shift();
          }
        };
        worker.stdout.on("data", lines);
        worker.stderr.on("data", lines);
        worker.on("message", (message: unknown) => {
          if (isWorkerMessage(message)) listener.message(message);
          else listener.bad(JSON.stringify(message));
        });
        worker.on("messageerror", (error: Error) => listener.bad(error.message));
        // An error that the thread did not catch: it ends with exit code 1, after this.
        worker.on("error", (error: Error) => lines(error.stack ?? error.message));
        worker.on("exit", (code) => listener.end({ type: "exit", code, signal: null, stderr: [...output] }));
        return {
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker thread has no target origin
          send: (message) => worker.postMessage(message),
          kill: () => void worker.terminate(),
        };
      },
    },
    {
      size: Math.max(1, size),
      cores,
      recycleAt: MEMORY_CAP,
      inWorker: isPoolWorker(workerData),
      log: (line) => capabilities.log.err(line),
      memory: { free: () => capabilities.freeMemory(), worker: WORKER_MEMORY, after: capabilities.timer },
    },
  );
}
