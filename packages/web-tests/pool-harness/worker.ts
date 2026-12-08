// The worker entry of the harness of tests/pool.spec.ts: the worker side of the browser transport
// (aula-app's serve.ts), with the test tasks (tasks.ts), and the player's text of a crash.

import { frames } from "../../aula-app/src/build/frames.ts";
import { workerCrash } from "../../aula-app/src/crash.ts";
import { serveWorker } from "../../aula-app/src/pool/serve.ts";
import * as tasks from "./tasks.ts";

serveWorker(
  {
    postMessage: (message, transfer) => {
      self.postMessage(message, { transfer });
    },
    addEventListener: (type: string, listener: (event: never) => void) => {
      Reflect.apply(self.addEventListener, self, [type, listener]);
    },
    close: () => {
      self.close();
    },
  },
  {
    load: async (module) => {
      if (module !== "tasks") throw new Error(`the harness has no task module ${module}`);
      return { ...tasks };
    },
    services: () => ({}),
    describe: (error) => workerCrash(error, frames),
  },
);
