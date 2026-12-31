// The script of the worker of the entry `@beff/aula-voice` (index.ts): an entry file.

import { serveTextVoice } from "./text-voice-worker.ts";

serveTextVoice(
  {
    postMessage: (message, transfer) => {
      self.postMessage(message, { transfer });
    },
    addEventListener: (type: string, listener: (event: never) => void) => {
      // The listeners of `WorkerScope` take the events of these types.
      Reflect.apply(self.addEventListener, self, [type, listener]);
    },
  },
  { caches: self.isSecureContext ? caches : null, subtle: self.isSecureContext ? crypto.subtle : null },
  (url) => fetch(url),
);
