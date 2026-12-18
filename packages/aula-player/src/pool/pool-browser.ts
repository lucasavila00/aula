// The browser transport of the worker pool (`aula-project`, #939): each worker is a
// Web Worker (`type: "module"`, the entry pool-worker.ts) that lives for many tasks. The page and
// a worker talk with `postMessage`; the buffers of the typed arrays, the ports, the canvases and
// the bitmaps in a message move (transfer.ts). The core (the queue, the state of each worker, the
// task protocol, the errors) is the one of the CLI.
//
// - Shared values: a worker asks the page for a value by its name (`shared`) on its first use, for
//   example the compiled modules of the engine (`getEngineModulesMemoized` of aula-engine) or the
//   weight file of the narrator. The page makes each value once and posts it to each worker that
//   asks. A `WebAssembly.Module` and a `SharedArrayBuffer` go with no copy; an `ArrayBuffer` is
//   copied for each worker (a page that is not cross-origin isolated has no `SharedArrayBuffer`).
//   The values are lazies of the pool's own scope (ADR 17): the pool closes it after its workers.
// - A worker with an error that no code handled (an `error` event, or a rejection) is stopped: its
//   task fails with the error, and the next task starts a new worker. `crashed` gets its crash (the
//   worker describes it with the engine: worker-crash.ts).
// - The size is at most 2 workers (#1517), and otherwise one worker for each CPU less the page's
//   thread, and not more than half the device memory holds, where the browser gives it
//   (`browserSize`): the narrator workers must not crowd out the page, the render worker and the
//   audio worklet on a real machine. The pool grows by need up to it
//   (`workersToStart` of the core). A browser frees
//   the memory of a worker only when the worker ends, so no worker is recycled after a task.
// - `run` in a worker of the pool throws `task-in-task`: a task never waits for another task.

import type { Capabilities, Capability } from "@beff/diy";
import type { Narrators } from "aula-voice";
import type { ClockCapability } from "aula-engine/capability";
import { Lazy, type TexCapability, type AssetsCapability, type RunStorageCapability } from "aula-engine";
import { createPool, poolSize, type Pool, type WorkerMessage } from "aula-project";

import type { FromWorker, ToWorker } from "./messages.ts";
import { transferables } from "./transfer.ts";
import { type Crash, placeText } from "../crash.ts";

/** The narrators of the worker of a task: one for each voice, loaded on its first cue. */
export type NarratorCapability = Capability<"narrator", Pick<Narrators, "of">>;

/** The worker pool of the page, for the code of the page. A task function never gets it. */
export type PoolCapability = Capability<"pool", Pool>;
/** What a task of the player may use: the engine, MathJax, the sampler and the narrator of its
 * worker. It has no pool. */
export type BrowserTaskCapabilities = Capabilities<
  AssetsCapability | ClockCapability | RunStorageCapability | NarratorCapability | TexCapability
>;

/** True in a worker of the pool (`markWorker`): `run` throws `task-in-task`. */
let inWorker = false;

/** The worker entry (serve.ts) calls it first: this thread is a worker of the pool. */
export function markWorker(): void {
  inWorker = true;
}

/** The size of the pool for `cpus` (`navigator.hardwareConcurrency`) and `deviceMemory`
 * (`navigator.deviceMemory`, in GiB, where the browser gives it): at most 2 workers (#1517), and
 * otherwise one worker for each CPU less the page's thread, not more than half the memory holds,
 * at least 1. */
export const browserSize = (cpus: number | undefined | null, deviceMemory?: number | null | undefined): number =>
  Math.min(
    2,
    poolSize(
      Math.max(1, (cpus ?? 2) - 1),
      deviceMemory == null ? Number.POSITIVE_INFINITY : (deviceMemory * 2 ** 30) / 2,
      WORKER_MEMORY,
    ),
  );

/** The Phonon workers of the page for `cpus`: at most 2 (#1517), otherwise `cpus` less 4, at least 1.
 * The first worker runs the thread build (3 threads, `phonon-runtime.ts`); each other worker runs
 * one thread. */
export const phononWorkers = (cpus: number): number => Math.min(2, Math.max(1, cpus - 4));

/** The memory of one worker with the engine and aula-voice loaded, in bytes: as in the CLI. */
const WORKER_MEMORY = 384 * 1024 * 1024;

/** The part of a Web Worker that the pool uses. */
interface PoolWorker {
  postMessage(message: ToWorker, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<FromWorker>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

/** The options of a browser pool. */
export interface BrowserPoolOptions {
  /** Starts one worker of the pool. */
  worker(): PoolWorker;
  /** The most workers for the tasks with no affinity (`browserSize`). */
  size: number;
  /** The values that a worker can ask for, by name: each is made once, on the first question. */
  shared: Readonly<Record<string, () => Promise<unknown>>>;
  /** A value that `shared` does not list, by its name (the file of a voice, whose pins the page
   * reads in the site bundle); undefined when there is none. */
  unlisted?: ((name: string) => (() => Promise<unknown>) | undefined | null) | null | undefined;
  /** A worker stopped with an error that no code handled: its crash. */
  crashed(crash: Crash): void;
  /** Writes a line about the pool (a bad message of a worker). */
  log(line: string): void;
}

/** The pool of the page: Web Workers of `options.worker`. */
export function browserPool(options: BrowserPoolOptions): Pool {
  const lazies = Lazy.scope();
  const value = lazies.keyed(async (name: string) => {
    const make = options.shared[name] ?? options.unlisted?.(name);
    if (make == null) throw new Error(`the pool shares no value ${name}`);
    return make();
  });
  const pool = createPool(
    {
      start(listener) {
        const worker = options.worker();
        let ended = false;
        /** The worker ends: the pool hears it one time, after the call that ends it. */
        const end = (event: Parameters<typeof listener.end>[0]): void => {
          if (ended) return;
          ended = true;
          worker.terminate();
          queueMicrotask(() => {
            listener.end(event);
          });
        };
        const post = (message: ToWorker): void => {
          // A shared value goes to each worker that asks: it is copied (or shared), never moved.
          if (!ended) worker.postMessage(message, message.kind === "shared" ? [] : transferables(message));
        };
        worker.addEventListener("message", (event) => {
          const message = event.data;
          switch (message.kind) {
            case "want":
              // A value that fails goes up to the page's error handler.
              void value(message.name).then((shared) => {
                post({ kind: "shared", name: message.name, value: shared });
              });
              return;
            case "crash":
              end({ type: "error", message: message.crash.message });
              options.crashed(message.crash);
              return;
            case "ready":
            case "result":
            case "fail":
              listener.message(message satisfies WorkerMessage);
              return;
            default:
              listener.bad(JSON.stringify(message));
          }
        });
        // A worker that did not load, or an error that its own handler did not take.
        worker.addEventListener("error", (event) => {
          event.preventDefault();
          const message = event.message || "the worker did not load";
          const place = placeText(event.filename, event.lineno, event.colno);
          end({ type: "error", message });
          options.crashed({ message, place, stack: place == null ? [] : [`at ${place}`] });
        });
        return {
          send(message) {
            post(message);
            if (message.kind === "shutdown") end({ type: "exit", code: 0, signal: null, stderr: [] });
          },
          kill() {
            end({ type: "exit", code: null, signal: "terminate", stderr: [] });
          },
        };
      },
    },
    {
      size: Math.max(1, options.size),
      recycleAt: Number.POSITIVE_INFINITY,
      inWorker,
      log: (line) => {
        options.log(line);
      },
    },
  );
  const close = async (): Promise<void> => {
    await pool.close();
    await lazies[Symbol.asyncDispose]();
  };
  return { ...pool, close, [Symbol.asyncDispose]: close };
}
