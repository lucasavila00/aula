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
import {
  type AssetsCapability,
  type EngineModules,
  getEngineModulesMemoized,
  once,
  type RunStorageCapability,
} from "aula-engine";
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import {
  createPool,
  type Pool,
  poolSize,
  type TaskRef,
  taskRef,
  WORKER_MEMORY,
  type WorkerListener,
  type WorkerMessage,
} from "aula-project";

import type { EnvCapability, TaskCapabilities, ThreadCapability } from "./capabilities.ts";
import { getCloud } from "./cloud.ts";

/** The worker entry (source in a checkout, compiled file in the npm package). */
const POOL_WORKER = new URL(import.meta.url.endsWith(".ts") ? "pool-worker.ts" : "pool-worker.js", import.meta.url);

/** The key of `workerData` that marks a worker of the pool: `run` in it throws `task-in-task`. */
const POOL_WORKER_MARK = "aulaPoolWorker";

/** Stop a worker after a task when its memory (its V8 heap and its external memory, with its
 * WebAssembly memory) is at or above this many bytes (1 GiB). One worker with the engine and
 * aula-voice holds about 300 MB. */
const MEMORY_CAP = 1024 * 1024 * 1024;

/** The priority of aula's threads (#1221): nice 10, below the desktop and the other programs. */
export const LOW_PRIORITY = 10;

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

/** The worker pool of this run (`nodePool`): one worker for each core that this
 * process may use, and not more than the free memory holds when it is made (`poolSize`), started by
 * need, each one only when the free memory holds it now. The cues of the narration and the
 * chapters of a render are its tasks. The run's `runStorage` closes it, also after an error. */
export function getPoolMemoized(capabilities: PoolCapabilities): Pool {
  return once(capabilities, "pool", () => {
    const { cores } = capabilities.env;
    return nodePool(capabilities, poolSize(cores, capabilities.env.freeMemory(), WORKER_MEMORY), cores);
  });
}

/** What starting a thread uses: aula's files (the engine of each worker), the values of the run,
 * the log and the threads. */
type ThreadCapabilities = Capabilities<AssetsCapability | LogCapability | RunStorageCapability | ThreadCapability>;

/** The thread of the pool with the compiled core modules of `capabilities`: `null` and a
 * `spawn-error` for the pool when the engine cannot load. */
async function startThread(
  capabilities: ThreadCapabilities,
  listener: WorkerListener,
): Promise<Worker | null | undefined> {
  let engine: EngineModules;
  try {
    engine = await getEngineModulesMemoized(capabilities);
  } catch (error: unknown) {
    if (!(error instanceof Error)) throw error;
    listener.end({ type: "spawn-error", message: error.message });
    return null;
  }
  // The worker downloads the hosted files from the aula-cloud install of the run.
  const cloud = await getCloud(capabilities);
  const options: WorkerOptions = {
    workerData: { [POOL_WORKER_MARK]: true, engine, cloud },
    stdout: true,
    stderr: true,
  };
  const worker: Worker = capabilities.thread(POOL_WORKER, options);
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
}

/** The pool of this process: at most `size` worker threads (`poolSize` in the CLI), each one only
 * when the free memory holds it now (`memoryHolds` of the pool). In a worker thread, its `run` throws
 * `task-in-task`. The first worker that starts writes one line to `log.err` with `size` and `cores`
 * (the count `size` was sized from). */
function nodePool(capabilities: PoolCapabilities, size: number, cores: number): Pool {
  const data: PoolWorkerData | undefined | null = workerData;
  return createPool(
    {
      start(listener) {
        // The thread starts with the compiled core modules of the engine, made one time. With no
        // engine there is no thread: the pool gets the error.
        const started = startThread(capabilities, listener);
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
