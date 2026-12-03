// The narrator in the build worker (src/build/): aula-voice in its worker, over the port that the
// page gives (start.ts). The build worker posts each request on the port, and the narrator worker
// posts its answers and the steps of its download there. An error of the narrator worker stops
// the app: the port's listener throws it to the build worker's error handler, which gives it to
// the page.

import { loadEngine } from "@beff/aula/run";
import { estimateNarration } from "@beff/aula/text";
import type { VoiceLike } from "@beff/aula-project";

import type { Speech } from "../capabilities.ts";
import { ForeignError } from "../crash.ts";
import type { SpeakRequest, WorkerMessage } from "./protocol.ts";

/** A listener that ignores the step. */
const quiet = (): void => undefined;

/** The narrator worker at the other end of `port`, which the page gives later. Requests wait for
 * it. */
export function portNarrator(port: Promise<MessagePort>): VoiceLike {
  let changed: (step: string) => void = quiet;
  let next = 0;
  /** The requests that wait for their speech: each one resolves its promise. */
  const waiting = new Map<number, (speech: Speech) => void>();
  void port.then((given) => {
    given.addEventListener("message", (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.kind === "download") {
        changed(message.step);
        return;
      }
      // An error that no code of the worker handled: it goes up to the error handler, which stops
      // the app.
      if (message.kind === "error") {
        given.close();
        throw new ForeignError(`the narrator stopped: ${message.message}`, message.stack);
      }
      const request = waiting.get(message.id);
      waiting.delete(message.id);
      request?.({ samples: message.samples, sampleRate: message.sampleRate, words: message.words });
    });
    given.start();
  });
  return {
    speak: async (words, speed) => {
      const given = await port;
      return new Promise((resolve) => {
        const request = next++;
        waiting.set(request, resolve);
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
        given.postMessage({ id: request, words, speed } satisfies SpeakRequest);
      });
    },
    // Until a cue is narrated, its clock is the engine's estimate from the text, with no word
    // times.
    time: async (words, speed) => {
      await loadEngine();
      const text = words.join(" ");
      const estimate = estimateNarration([{ text, words: [...words], kind: "paragraph", leadIn: 0, pause: 0, speed }]);
      return { samples: estimate.endFrame, sampleRate: estimate.sampleRate, words: null };
    },
    onDownload: (listener) => {
      changed = listener;
    },
  };
}
