// The worker's side of the calls of the page (calls.ts): it runs the function of each call, one at a time, and answers
// with its result. A function that gives a `Later` ends at once, and its answer goes to the page when its promise ends.
//
// Its one handler: an error that no code of the worker handled goes to the page as `crash`, and the page stops the worker.

import type { Capabilities, Capability } from "@beff/diy";
import { crashOf, placeText } from "aula-ui/crash";

import type { FromWorker, Later, ToWorker } from "./calls.ts";
import { transferables } from "./transfer.ts";

/** The part of a worker's global scope (`self`) that the worker side uses. */
export interface WorkerScope {
  postMessage(message: FromWorker, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<ToWorker>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  addEventListener(type: "unhandledrejection", listener: (event: PromiseRejectionEvent) => void): void;
}

/** Whether the function gives its answer later. */
const isLater = (value: unknown): value is Later<unknown> =>
  typeof value === "object" && value != null && "later" in value;

/** Serves `functions` with the bag `capabilities` in the worker of `scope`. `module` gets the compiled module that the page
 * gives. */
export function serveWorker<C extends Capability<string, unknown>>(
  capabilities: Capabilities<C>,
  scope: WorkerScope,
  functions: Readonly<Record<string, (capabilities: Capabilities<C>, arg: never) => unknown>>,
  module: (module: WebAssembly.Module) => void,
): void {
  const post = (message: FromWorker): void => {
    scope.postMessage(message, transferables(message));
  };
  scope.addEventListener("error", (event) => {
    event.preventDefault();
    const place = placeText(event.filename, event.lineno, event.colno);
    post({ kind: "crash", crash: crashOf(event.error ?? new Error(event.message), place) });
  });
  scope.addEventListener("unhandledrejection", (event) => {
    event.preventDefault();
    post({ kind: "crash", crash: crashOf(event.reason, null) });
  });
  /** The end of the last call. */
  let last: Promise<unknown> = Promise.resolve();
  scope.addEventListener("message", ({ data }) => {
    if (data.kind === "module") {
      module(data.module);
      return;
    }
    const { id, name, arg } = data;
    last = last.then(async () => {
      const run = functions[name];
      if (run == null) throw new Error(`the worker has no function ${name}`);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `call` of the page gives the argument of this function
      const value = await run(capabilities, arg as never);
      if (!isLater(value)) post({ kind: "result", id, value });
      // An error of the promise goes to the handler, as an error of the function does.
      else void value.later.then((late) => post({ kind: "result", id, value: late }));
    });
  });
  post({ kind: "ready" });
}
