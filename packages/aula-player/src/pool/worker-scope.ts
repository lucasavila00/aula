// The global scope of a worker of the pool, as its entry gives it to `serveWorker` (serve.ts), and the clock of its bag.

import type { Clock } from "aula-engine/capability";

import type { WorkerScope } from "./serve.ts";

/** The scope of this worker. `early` are the messages that came before its code loaded: they go first to the listener of
 * the messages. */
export const workerScope = (early: readonly MessageEvent[]): WorkerScope => ({
  postMessage: (message, transfer) => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
    self.postMessage(message, { transfer });
  },
  addEventListener: (type: string, listener: (event: never) => void) => {
    // The listeners of `WorkerScope` take the events of these types.
    Reflect.apply(self.addEventListener, self, [type, listener]);
    if (type === "message") for (const event of early) Reflect.apply(listener, undefined, [event]);
  },
  close: () => {
    self.close();
  },
});

/** The clock of this worker. */
export const workerClock: Clock = {
  now: () => performance.now(),
  wall: () => Date.now(),
  after: (seconds, then) => {
    const id = setTimeout(then, seconds * 1000);
    return {
      [Symbol.dispose]: () => {
        clearTimeout(id);
      },
    };
  },
};
