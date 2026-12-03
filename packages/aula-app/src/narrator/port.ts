// The narrator in the build worker (src/build/): aula-voice in its worker, over the port that the
// page gives (start.ts). The build worker posts each request on the port, and the narrator worker
// posts its answers there. A request is a speech (`speak`) or the clock of a cue with no audio
// (`time`, `timeAulaVoice`): the clock of a cue is the clock of its speech, so the build draws a
// chapter on it before its sound. An error of the narrator worker stops the app: the port's
// listener throws it to the build worker's error handler, which gives it to the page.

import type { Timing } from "@beff/aula-narration";
import type { VoiceLike } from "@beff/aula-project";

import type { Speech } from "../capabilities.ts";
import { ForeignError } from "../crash.ts";
import type { SpeakRequest, WorkerMessage } from "./protocol.ts";

/** The narrator worker at the other end of `port`, which the page gives later. Requests wait for
 * it. */
export function portNarrator(port: Promise<MessagePort>): VoiceLike {
  let next = 0;
  /** The requests that wait for their answer: each one resolves its promise. */
  const waiting = new Map<number, (answer: WorkerMessage) => void>();
  void port.then((given) => {
    given.addEventListener("message", (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      // An error that no code of the worker handled: it goes up to the error handler, which stops
      // the app.
      if (message.kind === "error") {
        given.close();
        throw new ForeignError(`the narrator stopped: ${message.message}`, message.stack);
      }
      const request = waiting.get(message.id);
      waiting.delete(message.id);
      request?.(message);
    });
    given.start();
  });
  /** Posts a request of `kind` and waits for its answer. */
  const ask = async (kind: SpeakRequest["kind"], words: readonly string[], speed: number): Promise<WorkerMessage> => {
    const given = await port;
    return new Promise((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
      given.postMessage({ id, kind, words, speed } satisfies SpeakRequest);
    });
  };
  return {
    speak: async (words, speed): Promise<Speech> => {
      const answer = await ask("speak", words, speed);
      if (answer.kind !== "speech") throw new Error(`the narrator answered ${answer.kind} to a speech`);
      return { samples: answer.samples, sampleRate: answer.sampleRate, words: answer.words };
    },
    time: async (words, speed): Promise<Timing> => {
      const answer = await ask("time", words, speed);
      if (answer.kind !== "timing") throw new Error(`the narrator answered ${answer.kind} to a clock`);
      return { samples: answer.samples, sampleRate: answer.sampleRate, words: answer.words };
    },
  };
}
