// A worker of a voice, for its two sides: the page hears when its code runs and the error that stops it, and the script of the
// worker tells them. Each voice adds its own messages.

import {
  type After,
  type Crash,
  CrashError,
  type ErrorScope,
  onWorkerError,
  startLimit,
  workerCrash,
} from "aula-ui/crash";

/** Worker to page: its code runs, or an error stopped it. */
type FromAnyWorker = { readonly kind: "listens" } | { readonly kind: "crash"; readonly crash: Crash };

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
  /** The clock of the page. */
  readonly after: After;
  /** Gets each message of the voice. */
  readonly hear: (message: From) => void;
  /** Gets the first error of the worker, which stops it: also when its code does not run in time. */
  readonly failed: (error: Error) => void;
}

/** A worker that the page hears. */
interface HeardWorker {
  /** Resolves when the code of the worker runs: a message before that can be lost. */
  readonly listens: Promise<void>;
  /** Stops the worker. */
  readonly stop: () => void;
}

const isOfAny = (message: { readonly kind: string }): message is FromAnyWorker =>
  message.kind === "listens" || message.kind === "crash";

/** Hears `worker`. */
export function hearWorker<To, From extends { readonly kind: string }>({
  worker,
  script,
  after,
  hear,
  failed,
}: WorkerParts<To, From>): HeardWorker {
  const listens = Promise.withResolvers<void>();
  let listening = false;
  let ended = false;
  const stop = (): void => {
    ended = true;
    limit[Symbol.dispose]();
    worker.terminate();
  };
  const end = (crash: Crash): void => {
    if (ended) return;
    stop();
    failed(new CrashError(crash));
  };
  const limit = startLimit(after, script, end);
  worker.addEventListener("message", ({ data }) => {
    if (!isOfAny(data)) hear(data);
    else if (data.kind === "crash") end(data.crash);
    else {
      listening = true;
      limit[Symbol.dispose]();
      listens.resolve();
    }
  });
  worker.addEventListener("error", (event) => {
    end(workerCrash(event, script, listening));
  });
  return { listens: listens.promise, stop };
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
