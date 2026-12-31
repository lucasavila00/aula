// The global scope of a worker of the page, as its entry gives it to `serveWorker` (serve.ts) or to `serveVoice`, and the clock of its bag.

import type { VoiceScope } from "@beff/aula-voice/prepared";
import type { Clock, Http } from "aula-engine/capability";

import type { WorkerScope } from "./serve.ts";

/** The scope of this worker. */
export const workerScope: WorkerScope & VoiceScope = {
  postMessage: (message: unknown, transfer: Transferable[]) => {
    self.postMessage(message, { transfer });
  },
  addEventListener: (type: string, listener: (event: never) => void) => {
    // The listeners of `WorkerScope` take the events of these types.
    Reflect.apply(self.addEventListener, self, [type, listener]);
  },
};

/** The network of this worker. `fetch` takes no null: each other field of the request goes to it. */
export const workerHttp: Http = (url, init) =>
  fetch(url, Object.fromEntries(Object.entries(init ?? {}).filter(([, value]) => value != null)));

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
