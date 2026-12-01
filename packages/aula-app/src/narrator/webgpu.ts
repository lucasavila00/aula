// A narrator in a Web Worker, so the page keeps playing while it speaks: Kokoro v1.0 on WebGPU
// (worker.ts) or tiny-voca on WebAssembly (tiny-voca-worker.ts). The entry file makes the
// worker. The narrator starts it when it is made, and the worker loads its model at its start:
// the download runs while the page loads, not after the first request. The worker posts each of
// its steps (@beff/aula-narration's steps.ts) as a status. An error of the worker stops the app:
// the worker's listener throws it to the page's error handler (crash.ts).

import { loadEngine } from "@beff/aula/run";
import { estimateNarration } from "@beff/aula/text";
import type { Narrator } from "@beff/aula-narration";

import type { Speech } from "../capabilities.ts";
import { ForeignError, placeStack } from "../crash.ts";
import type { SpeakRequest, WorkerMessage } from "./protocol.ts";

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** The narrator `id` over the worker that `make` starts. It starts the worker now. */
export function workerNarrator(id: string, make: () => Worker): Narrator {
  let worker: Worker | null = null;
  let changed: (status: string) => void = quiet;
  /** The current step, for a listener that comes after it. */
  let step = "";
  const show = (status: string): void => {
    step = status;
    changed(status);
  };
  let next = 0;
  /** The requests that wait for their speech: each one resolves its promise. */
  const waiting = new Map<number, (speech: Speech) => void>();
  const get = (): Worker => {
    if (worker) return worker;
    show("loading the narrator");
    const made = make();
    made.addEventListener("message", (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.kind === "status") {
        show(message.text);
        return;
      }
      // An error that no code of the worker handled: it goes up to the page's error handler,
      // which stops the app.
      if (message.kind === "error") {
        made.terminate();
        throw new ForeignError(`the narrator stopped: ${message.message}`, message.stack);
      }
      const request = waiting.get(message.id);
      waiting.delete(message.id);
      request?.({ samples: message.samples, sampleRate: message.sampleRate, words: message.words });
    });
    // An error that the worker threw, or a worker that did not load: the same.
    made.addEventListener("error", (event) => {
      event.preventDefault();
      made.terminate();
      throw new ForeignError(
        `the narrator stopped: ${event.message || "its worker did not load"}`,
        placeStack(event.filename, event.lineno, event.colno),
      );
    });
    worker = made;
    return made;
  };
  get();
  const speak = (text: string, speed: number): Promise<Speech> =>
    new Promise((resolve) => {
      const request = next++;
      waiting.set(request, resolve);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
      get().postMessage({ id: request, text, speed } satisfies SpeakRequest);
    });
  return {
    id,
    speak,
    // The page has no duration predictor: until a cue is narrated, its clock is the engine's
    // estimate from the text, with no word times.
    time: async (text, speed) => {
      await loadEngine();
      const estimate = estimateNarration([{ text, kind: "paragraph", leadIn: 0, pause: 0, speed }]);
      return { samples: estimate.endFrame, sampleRate: estimate.sampleRate, words: [] };
    },
    onStatus: (listener) => {
      changed = listener;
      listener(step);
    },
  };
}
