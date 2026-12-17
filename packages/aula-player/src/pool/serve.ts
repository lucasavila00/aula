// The worker side of the browser transport of the worker pool (pool-browser.ts): it answers each
// task of the page, one at a time, with the export of its task module (`serveTasks` of the core).
// The entry file (pool-worker.ts, or a test's) gives it its bag (the worker's lazies), the
// worker's scope, the loader of the task modules and the capabilities of a task. The page gives a
// shared value (the engine's modules, the weight file) when the worker asks for it (`shared`): the
// worker asks once for each name, a lazy of the worker's lazies.
//
// Its one handler: an error that no code of the worker handled (an `error` event, or a rejection)
// goes to the page as `crash`, with its message and its stack; the page stops the worker.

import type { Capabilities } from "@beff/diy";
import { type RunStorageCapability, once } from "aula-engine";
import { serveTasks } from "aula-project";

import type { Crash } from "../crash.ts";
import type { FromWorker, ToWorker } from "./messages.ts";
import { markWorker } from "./pool-browser.ts";
import { transferables } from "./transfer.ts";

/** The part of a worker's global scope (`self`) that the worker side uses. */
export interface WorkerScope {
  postMessage(message: FromWorker, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<ToWorker>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  addEventListener(type: "unhandledrejection", listener: (event: PromiseRejectionEvent) => void): void;
  close(): void;
}

/** What the entry file gives the worker side. */
export interface ServeOptions {
  /** The task module `module`: its exports by name. */
  load(module: string): Promise<Record<string, unknown>>;
  /** The capabilities of a task, made once; `shared` gives a value of the page by its name. */
  services(shared: (name: string) => Promise<unknown>): unknown;
  /** The crash of an error that no code handled. */
  describe(error: unknown): Promise<Crash>;
}

/** Serves the tasks of the page in the worker of `scope`. */
export function serveWorker(
  capabilities: Capabilities<RunStorageCapability>,
  scope: WorkerScope,
  options: ServeOptions,
): void {
  markWorker();
  const post = (message: FromWorker): void => {
    scope.postMessage(message, transferables(message));
  };
  const crash = (error: unknown): void => {
    void options.describe(error).then((described) => {
      post({ kind: "crash", crash: described });
    });
  };
  scope.addEventListener("error", (event) => {
    event.preventDefault();
    crash(event.error ?? new Error(event.message));
  });
  scope.addEventListener("unhandledrejection", (event) => {
    event.preventDefault();
    crash(event.reason);
  });
  /** The asks that the page did not answer yet, by name. */
  const pending = new Map<string, PromiseWithResolvers<unknown>>();
  const shared = (name: string): Promise<unknown> =>
    once(capabilities, `shared:${name}`, () => {
      const reply = Promise.withResolvers<unknown>();
      pending.set(name, reply);
      post({ kind: "want", name });
      return reply.promise;
    });
  const serve = serveTasks(
    options.services(shared),
    post,
    () => 0,
    (module: string) => once(capabilities, `task-module:${module}`, () => options.load(module)),
  );
  // One task at a time, in the order they came.
  let chain = Promise.resolve(true);
  scope.addEventListener("message", (event) => {
    const message = event.data;
    if (message.kind === "shared") {
      pending.get(message.name)?.resolve(message.value);
      pending.delete(message.name);
      return;
    }
    chain = chain.then(async (open) => {
      if (!open) return false;
      const more = await serve(message);
      if (!more) scope.close();
      return more;
    });
  });
  post({ kind: "ready" });
}
