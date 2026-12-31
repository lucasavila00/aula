// The script of the worker of the entry `@beff/aula-voice` (index.ts): an entry file.

import { serveTextVoice } from "./text-voice-worker.ts";

serveTextVoice({
  store: { caches: self.isSecureContext ? caches : null, subtle: self.isSecureContext ? crypto.subtle : null },
  get: (url) => fetch(url),
  post: (message, transfer) => {
    self.postMessage(message, { transfer });
  },
  listen: (listener) => {
    self.addEventListener("message", ({ data }) => {
      listener(data);
    });
  },
  errors: self,
});
