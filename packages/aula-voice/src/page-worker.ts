// A worker of a voice, for its two sides: the page hears when its code runs and the error that stops it, and the script of the
// worker tells them. Each voice adds its own messages.

import { type Crash, CrashError, type ErrorScope, onWorkerError, workerCrash } from "aula-ui/crash";

/** Worker to page: its code runs, or an error stopped it. */
export type FromAnyWorker = { readonly kind: "listens" } | { readonly kind: "crash"; readonly crash: Crash };

/** The part of a Web Worker that the page uses: it gets the messages `To`, and gives the messages `From`. */
export interface PageWorker<To, From> {
  postMessage(message: To, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<From | FromAnyWorker>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  terminate(): void;
}

/** What the page does with a worker. */
interface WorkerParts<To, From> {
  readonly worker: PageWorker<To, From>;
  /** The URL of its script. */
  readonly script: string;
  /** Gets each message of the voice. */
  readonly hear: (message: From) => void;
  /** Gets the first error of the worker, which stops it. */
  readonly failed: (error: Error) => void;
}

const isOfAny = (message: { readonly kind: string }): message is FromAnyWorker =>
  message.kind === "listens" || message.kind === "crash";

/** Hears `worker`. It resolves when the code of the worker runs: a message before that can be lost. */
export function hearWorker<To, From extends { readonly kind: string }>({
  worker,
  script,
  hear,
  failed,
}: WorkerParts<To, From>): Promise<void> {
  const listens = Promise.withResolvers<void>();
  let listening = false;
  let ended = false;
  const end = (crash: Crash): void => {
    if (ended) return;
    ended = true;
    worker.terminate();
    failed(new CrashError(crash));
  };
  worker.addEventListener("message", ({ data }) => {
    if (!isOfAny(data)) hear(data);
    else if (data.kind === "crash") end(data.crash);
    else {
      listening = true;
      listens.resolve();
    }
  });
  worker.addEventListener("error", (event) => {
    end(workerCrash(event, script, listening));
  });
  return listens.promise;
}

/** The part of a worker's global scope (`self`) that a voice uses. */
export interface WorkerScope<To, From> extends ErrorScope {
  postMessage(message: From | FromAnyWorker, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<To>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  addEventListener(type: "unhandledrejection", listener: (event: PromiseRejectionEvent) => void): void;
}

/** Gives `hear` each message of the page, in the worker of `scope`. */
export function serveWorker<To, From>(scope: WorkerScope<To, From>, hear: (message: To) => void): void {
  onWorkerError(scope, (crash) => {
    scope.postMessage({ kind: "crash", crash }, []);
  });
  scope.addEventListener("message", ({ data }) => {
    hear(data);
  });
  scope.postMessage({ kind: "listens" }, []);
}
