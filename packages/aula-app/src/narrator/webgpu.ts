// A narrator in a Web Worker, so the page keeps playing while it speaks: Kokoro v1.0 on WebGPU
// (worker.ts) or tiny-voca on WebAssembly (tiny-voca-worker.ts). The entry file makes the
// worker. The narrator starts it when it is made, and the worker loads its model at its start:
// the download runs while the page loads, not after the first request. The worker posts each of
// its steps (@beff/aula-narration's steps.ts) as a status.

import { estimateNarration } from "@beff/aula/text";
import type { Narrator } from "@beff/aula-narration";

import type { Speech } from "../capabilities.ts";
import type { SpeakRequest, WorkerMessage } from "./protocol.ts";

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** The narrator `id` over the worker that `make` starts. It starts the worker now, and again
 * at the next request after the worker stops. */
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
  const waiting = new Map<number, { resolve: (speech: Speech) => void; reject: (error: Error) => void }>();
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
      const request = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.kind === "speech") {
        request?.resolve({ samples: message.samples, sampleRate: message.sampleRate, words: message.words });
      } else request?.reject(new Error(`narration failed: ${message.error}`));
    });
    // An error that the worker did not catch, or a worker that did not load: it stops.
    made.addEventListener("error", (event) => {
      made.terminate();
      for (const request of waiting.values())
        request.reject(new Error(`the narrator stopped: ${event.message || "its worker did not load"}`));
      waiting.clear();
      show("");
      worker = null;
    });
    worker = made;
    return made;
  };
  get();
  const speak = (text: string, speed: number): Promise<Speech> =>
    new Promise((resolve, reject) => {
      const request = next++;
      waiting.set(request, { resolve, reject });
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
      get().postMessage({ id: request, text, speed } satisfies SpeakRequest);
    });
  return {
    id,
    speak,
    // The page has no duration predictor: until a cue is narrated, its clock is the engine's
    // estimate from the text, with no word times.
    time: (text, speed) => {
      const estimate = estimateNarration([{ text, kind: "paragraph", leadIn: 0, pause: 0, speed }]);
      return Promise.resolve({ samples: estimate.endFrame, sampleRate: estimate.sampleRate, words: [] });
    },
    onStatus: (listener) => {
      changed = listener;
      listener(step);
    },
  };
}
