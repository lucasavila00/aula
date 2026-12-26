// The page's side of a worker: it calls the functions that the worker serves (serve.ts), one after the other. The objects
// of a message move (transfer.ts): the buffers, the ports, the canvases and the bitmaps.
//
// An error in the worker stops the app: the page gets its crash. So a call has no failure.

import { type Crash, crashOf, FileError, ForeignError, placeStack } from "aula-ui/crash";

import { transferables } from "./transfer.ts";

/** Page to worker: a call of the function `name`, or a value that the worker waits for (`WorkerValues`). */
export type ToWorker =
  | { readonly kind: "call"; readonly id: number; readonly name: string; readonly arg: unknown }
  | { readonly kind: "module"; readonly module: WebAssembly.Module };

/** Worker to page: its code loaded, the result of a call, or an error that no code of the worker handled. */
export type FromWorker =
  | { readonly kind: "ready" }
  | { readonly kind: "result"; readonly id: number; readonly value: unknown }
  | { readonly kind: "crash"; readonly crash: Crash };

/** The functions of a worker, by name: each takes the bag of the worker and one argument. */
type Functions = Readonly<Record<string, (capabilities: never, arg: never) => unknown>>;

/** What a function gives when its answer comes later: the worker runs the next call at once. */
export interface Later<T> {
  readonly later: Promise<T>;
}

/** The answer of a function that gives `R`. */
type Answer<R> = R extends Later<infer T> ? T : R;

/** A worker with the functions `F`. */
export interface WorkerCalls<F extends Functions> {
  /** Calls the function `name` after the calls before it. */
  call<N extends keyof F & string>(name: N, arg: Parameters<F[N]>[1]): Promise<Answer<Awaited<ReturnType<F[N]>>>>;
  /** Gives the worker its compiled module (`module` of serve.ts). */
  module(module: WebAssembly.Module): void;
  /** Stops the worker. */
  stop(): void;
}

/** The part of a Web Worker that the page uses. */
export interface PageWorker {
  postMessage(message: ToWorker, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<FromWorker>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

/** The calls to `worker`, whose script is at the URL `script`. `crashed` gets the first error of the worker. */
export function workerCalls<F extends Functions>(
  worker: PageWorker,
  script: string,
  crashed: (crash: Crash) => void,
): WorkerCalls<F> {
  /** The messages before the worker listens: null when it does. */
  let early: ToWorker[] | null | undefined = [];
  let ended = false;
  let last = 0;
  const waiting = new Map<number, (value: unknown) => void>();
  const post = (message: ToWorker): void => {
    if (early == null) worker.postMessage(message, transferables(message));
    else early.push(message);
  };
  const end = (crash: Crash): void => {
    if (ended) return;
    ended = true;
    worker.terminate();
    crashed(crash);
  };
  worker.addEventListener("message", ({ data }) => {
    switch (data.kind) {
      case "ready": {
        const messages = early ?? [];
        early = null;
        messages.forEach(post);
        return;
      }
      case "result":
        waiting.get(data.id)?.(data.value);
        waiting.delete(data.id);
        return;
      case "crash":
        end(data.crash);
        return;
    }
  });
  // A worker that did not load, or an error that its own handler did not take.
  worker.addEventListener("error", (event) => {
    event.preventDefault();
    const message = event.message || "the worker did not load";
    // The event of a script that is not there has no message and no place.
    const error =
      event.message === "" || event.message == null
        ? null
        : new ForeignError(message, placeStack(event.filename, event.lineno, event.colno));
    end(crashOf(early == null ? (error ?? message) : new FileError(script, error), null));
  });
  return {
    call: (name, arg) => {
      const id = last++;
      const { promise, resolve } = Promise.withResolvers<unknown>();
      waiting.set(id, resolve);
      post({ kind: "call", id, name, arg });
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the worker answers with the result of this function
      return promise as Promise<never>;
    },
    module: (module) => {
      post({ kind: "module", module });
    },
    stop: () => {
      ended = true;
      worker.terminate();
    },
  };
}
