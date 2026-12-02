// A narrator in a worker, as the build worker (src/build/) sees it: the port that the page gave
// (start.ts). The build worker posts each request on the port, and the narrator worker posts its
// answers and each of its steps (@beff/aula-narration's steps.ts) there. An error of the narrator
// worker stops the app: the port's listener throws it to the build worker's error handler, which
// gives it to the page.

import { loadEngine } from "@beff/aula/run";
import { estimateNarration } from "@beff/aula/text";
import type { Narrator } from "@beff/aula-narration";

import type { Speech } from "../capabilities.ts";
import { ForeignError } from "../crash.ts";
import type { SpeakRequest, WorkerMessage } from "./protocol.ts";

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** The narrator `id` of the narrator worker at the other end of `port`. */
export function portNarrator(id: string, port: MessagePort): Narrator {
  let changed: (status: string) => void = quiet;
  /** The current step, for a listener that comes after it. The worker loads from its start. */
  let step = "loading the narrator";
  let next = 0;
  /** The requests that wait for their speech: each one resolves its promise. */
  const waiting = new Map<number, (speech: Speech) => void>();
  port.addEventListener("message", (event: MessageEvent<WorkerMessage>) => {
    const message = event.data;
    if (message.kind === "status") {
      step = message.text;
      changed(message.text);
      return;
    }
    // An error that no code of the worker handled: it goes up to the error handler, which stops
    // the app.
    if (message.kind === "error") {
      port.close();
      throw new ForeignError(`the narrator stopped: ${message.message}`, message.stack);
    }
    const request = waiting.get(message.id);
    waiting.delete(message.id);
    request?.({ samples: message.samples, sampleRate: message.sampleRate, words: message.words });
  });
  port.start();
  return {
    id,
    speak: (text, speed) =>
      new Promise((resolve) => {
        const request = next++;
        waiting.set(request, resolve);
        port.postMessage({ id: request, text, speed } satisfies SpeakRequest);
      }),
    // The browser has no duration predictor: until a cue is narrated, its clock is the engine's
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
