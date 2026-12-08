// The browser transport of the worker pool (`@beff/aula-project/pool`, #939): each worker is a
// Web Worker (`type: "module"`, the entry pool-worker.ts) that lives for many tasks. The page and
// a worker talk with `postMessage`; the buffers of the typed arrays, the ports, the canvases and
// the bitmaps in a message move (transfer.ts). The core (the queue, the state of each worker, the
// task protocol, the errors) is the one of the CLI.
//
// - Shared values: a worker asks the page for a value by its name (`shared`) on its first use, for
//   example the compiled modules of the engine (`engineFiles` of @beff/aula-core/run) or the
//   weight file of the narrator. The page makes each value once and posts it to each worker that
//   asks. A `WebAssembly.Module` and a `SharedArrayBuffer` go with no copy; an `ArrayBuffer` is
//   copied for each worker (a page that is not cross-origin isolated has no `SharedArrayBuffer`).
// - A worker with an error that no code handled (an `error` event, or a rejection) is stopped: its
//   task fails with the error, and the next task starts a new worker. `crashed` gets the message and
//   the stack.
// - The size is one worker for each CPU less the page's thread (`browserSize`). A browser frees
//   the memory of a worker only when the worker ends, so no worker is recycled after a task.
// - `run` in a worker of the pool throws `task-in-task`: a task never waits for another task.

import type { Capabilities, Capability } from "@beff/diy";
import type { AulaVoice } from "@beff/aula-narration/narrator";
import { createPool, type Pool, type TaskRef, type WorkerMessage } from "@beff/aula-project/pool";

import type { FromWorker, ToWorker } from "./messages.ts";
import { transferables } from "./transfer.ts";

/** The narrator of the worker of a task (aula-voice, loaded on its first cue). */
export type NarratorCapability = Capability<"narrator", AulaVoice>;
/** What a task of the player may use: the narrator of its worker. It has no pool. */
export type BrowserTaskCapabilities = Capabilities<NarratorCapability>;

/** The task modules of the player's pool, by the name that a task gives (pool-worker.ts loads
 * them). */
export interface TaskModules {
  cue: typeof import("@beff/aula-narration/cue-task");
  build: typeof import("../build/build-task.ts");
  render: typeof import("../render/render-task.ts");
}

/** The argument and the result of the export `N` of the task module `M`: never when it needs more
 * than `BrowserTaskCapabilities` (a task gets no pool). */
type TaskOf<M extends keyof TaskModules, N extends keyof TaskModules[M]> = TaskModules[M][N] extends (
  capabilities: BrowserTaskCapabilities,
  arg: infer A,
) => infer R
  ? TaskRef<A, Awaited<R>>
  : never;

/** The task `name` of the task module `module` of the player's pool. */
export function browserTask<M extends keyof TaskModules, N extends keyof TaskModules[M] & string>(
  module: M,
  name: N,
): TaskOf<M, N> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the types of the argument and the result are only types
  return { module, name } as TaskOf<M, N>;
}

/** True in a worker of the pool (`markWorker`): `run` throws `task-in-task`. */
let inWorker = false;

/** The worker entry (serve.ts) calls it first: this thread is a worker of the pool. */
export function markWorker(): void {
  inWorker = true;
}

/** The size of the pool for `cpus` (`navigator.hardwareConcurrency`): one worker for each CPU
 * less the page's thread, at least 1. */
export const browserSize = (cpus: number | undefined): number => Math.max(1, (cpus ?? 2) - 1);

/** The part of a Web Worker that the pool uses. */
export interface PoolWorker {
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
  /** A worker stopped with an error that no code handled: its message and its stack. */
  crashed(message: string, stack: string): void;
  /** Writes a line about the pool (a bad message of a worker). */
  log(line: string): void;
}

/** The pool of the page: Web Workers of `options.worker`. */
export function browserPool(options: BrowserPoolOptions): Pool {
  const made = new Map<string, Promise<unknown>>();
  const value = (name: string): Promise<unknown> => {
    let found = made.get(name);
    if (found === undefined) {
      const make = options.shared[name];
      found = make === undefined ? Promise.reject(new Error(`the pool shares no value ${name}`)) : make();
      made.set(name, found);
    }
    return found;
  };
  return createPool(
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
          if (!ended) worker.postMessage(message, transferables(message));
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
              end({ type: "error", message: message.message });
              options.crashed(message.message, message.stack);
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
          const place = event.filename === "" ? "" : `    at ${event.filename}:${String(event.lineno)}:${String(event.colno)}`;
          end({ type: "error", message });
          options.crashed(message, place);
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
      log: options.log,
    },
  );
}
