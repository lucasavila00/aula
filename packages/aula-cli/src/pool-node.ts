// The Node transport of the worker pool (`aula-project`): each worker is a worker
// thread (`pool-worker.ts`) that lives for many tasks. The messages are posted (structured clone;
// the samples of a cue are transferred, not copied). Threads, not processes: the threads of one
// process share the compiled code of WebAssembly, so a second worker costs about 100 MB, not 320 MB,
// and the compiled core modules of the engine are posted to each thread (`getEngineModulesMemoized`).
// `terminate()` ends a thread and frees its WebAssembly memory, so a worker whose memory is high
// after a task is still stopped and replaced (`MEMORY_CAP`). The output of a thread goes to the
// log, and its last lines are in the error of a worker that does not start.

import { type Worker, type WorkerOptions, workerData } from "node:worker_threads";

import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, getEngineModulesMemoized, once, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { attempt, createPool, type Pool, poolSize, type TaskRef, taskRef, type WorkerMessage } from "aula-project";

import type { EnvCapability, TaskCapabilities, ThreadCapability } from "./capabilities.ts";

/** The worker entry (source in a checkout, compiled file in the npm package). */
export const POOL_WORKER = new URL(
  import.meta.url.endsWith(".ts") ? "pool-worker.ts" : "pool-worker.js",
  import.meta.url,
);

/** The key of `workerData` that marks a worker of the pool: `run` in it throws `task-in-task`. */
const POOL_WORKER_MARK = "aulaPoolWorker";

/** Stop a worker after a task when its memory (its V8 heap and its external memory, with its
 * WebAssembly memory) is at or above this many bytes (1 GiB). One worker with the engine and
 * aula-voice holds about 300 MB. */
const MEMORY_CAP = 1024 * 1024 * 1024;

/** The memory of one worker at its peak, in bytes, for the size of the pool (`poolSize`) and before
 * each worker starts (`memoryHolds`): in `aula export` of fixtures/bank-funding-and-solvency, 8
 * worker threads that narrate and render added about 3.0 GB to the process, about 380 MB each.
 * The estimate is 512 MB, above that, so that a burst of starts stays in the memory (#1221). */
export const WORKER_MEMORY = 512 * 1024 * 1024;

/** The priority of aula's threads (#1221): nice 10, below the desktop and the other programs. */
export const LOW_PRIORITY = 10;

/** The cores of the machine in `/proc/cpuinfo` (Linux): the distinct pairs of `physical id` and
 * `core id`. Undefined when the text has no core ids (another system, or a CPU that does not list
 * them). */
export function physicalCores(cpuinfo: string): number | undefined | null {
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

/** The `workerData` that `nodePool` starts a worker with, written in this process in the
 * same run: the pool reads it as this type, with no check. */
interface PoolWorkerData {
  readonly [POOL_WORKER_MARK]?: boolean | null | undefined;
}

/** What the Node pool uses: aula's files (the engine of each worker), the values of the run, the
 * log, the threads, the clock (the wait for memory), and the cores and the free memory. */
type PoolCapabilities = Capabilities<
  AssetsCapability | ClockCapability | EnvCapability | LogCapability | RunStorageCapability | ThreadCapability
>;

/** The key of the pool in `runStorage`. */
export const POOL_KEY = "pool";

/** The worker pool of this run (`nodePool` of `POOL_WORKER`): one worker for each core that this
 * process may use, and not more than the free memory holds when it is made (`poolSize`), started by
 * need, each one only when the free memory holds it now. The cues of the narration and the
 * chapters of a render are its tasks. The run's `runStorage` closes it, also after an error. */
export function getPoolMemoized(capabilities: PoolCapabilities): Pool {
  return once(capabilities, POOL_KEY, () => {
    const { cores } = capabilities.env;
    return nodePool(capabilities, poolSize(cores, capabilities.env.freeMemory(), WORKER_MEMORY), POOL_WORKER, cores);
  });
}

/** The pool of this process: at most `size` worker threads (`poolSize` in the CLI), each one only
 * when the free memory holds it now (`memoryHolds` of the pool). In a worker thread, its `run` throws
 * `task-in-task`. `entry` is the worker entry (a test passes its own). With `cores` (the count `size`
 * was sized from), the first worker that starts writes one line to `log.err` with both numbers. */
export function nodePool(
  capabilities: PoolCapabilities,
  size: number,
  entry: URL,
  cores?: number | null | undefined,
): Pool {
  const data: PoolWorkerData | undefined | null = workerData;
  return createPool(
    {
      start(listener) {
        // The thread starts with the compiled core modules of the engine, made one time. With no
        // engine there is no thread: the pool gets the error.
        const started = attempt(getEngineModulesMemoized(capabilities)).then((modules): Worker | null | undefined => {
          if (modules._tag === "Left") {
            listener.end({ type: "spawn-error", message: modules.left.message });
            return null;
          }
          const engine = modules.right;
          const options: WorkerOptions = {
            workerData: { [POOL_WORKER_MARK]: true, engine },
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
          // The worker is aula's own (`pool-worker.ts`, this run): its messages are read as
          // their type, as the browser transport reads them (`pool/messages.ts` of aula-player).
          worker.on("message", (message: WorkerMessage) => {
            switch (message.kind) {
              case "ready":
              case "result":
              case "fail":
                listener.message(message);
                return;
              default:
                listener.bad(JSON.stringify(message));
            }
          });
          worker.on("messageerror", (error: Error) => listener.bad(error.message));
          // An error that the thread did not catch: it ends with exit code 1, after this.
          worker.on("error", (error: Error) => lines(error.stack ?? error.message));
          worker.on("exit", (code) => listener.end({ type: "exit", code, signal: null, stderr: [...output] }));
          return worker;
        });
        return {
          send: (message) =>
            void started.then((worker) => {
              // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker thread has no target origin
              worker?.postMessage(message);
            }),
          kill: () => void started.then((worker) => worker?.terminate()),
        };
      },
    },
    {
      size: Math.max(1, size),
      cores,
      recycleAt: MEMORY_CAP,
      inWorker: data?.[POOL_WORKER_MARK] === true,
      log: (line) => capabilities.log.err(line),
      memory: {
        free: () => capabilities.env.freeMemory(),
        worker: WORKER_MEMORY,
        after: (seconds, then) => capabilities.clock.after(seconds, then),
      },
    },
  );
}
