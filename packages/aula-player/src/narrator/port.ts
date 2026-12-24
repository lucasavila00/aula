// The narrator of the build (src/build/): the page's narrator, over the port that the page gives
// to the build task. The build posts each request on the port, and the page posts the answers
// there (serve.ts): it runs each speech as a task on the worker pool, and reads each final sound of a prebuilt voice from
// the host. An error of the narrator stops the app: the port's listener throws it to the error handler of
// the build's worker, which gives it to the page.

import { fault } from "aula-engine";
import { readVideoTimes } from "aula-engine/contract";
import type { VoiceLike } from "aula-project";
import { ForeignError } from "aula-ui/crash";

import type { NarratorAnswer, NarratorRequest } from "./protocol.ts";

/** The workers of the page that speak: the workers of the pool for aula-voice, and the
 * Phonon workers for a Phonon voice (services.ts). The build has at most this many requests in
 * work, so no sentence waits in the queue of the pool. */
export interface NarratorWorkers {
  aulaVoice: number;
  phonon: number;
}

/** The narrator at the other end of `port`, with the workers of the page. The voice of each
 * request is the voice that its video was resolved for (#1461). */
export function portNarrator(port: MessagePort, workers: NarratorWorkers): VoiceLike {
  let next = 0;
  /** The requests that wait for their answer: each one resolves its promise. */
  const waiting = new Map<number, (answer: NarratorAnswer) => void>();
  port.addEventListener("message", (event: MessageEvent<NarratorAnswer>) => {
    const message = event.data;
    // A request that failed: it goes up to the error handler, which stops the app.
    if (message.kind === "error") {
      port.close();
      throw new ForeignError(`the narrator stopped: ${message.message}`, message.stack);
    }
    const request = waiting.get(message.id);
    waiting.delete(message.id);
    request?.(message);
  });
  port.start();
  /** Posts the request that `of` gives for its id, and waits for its answer. */
  const ask = (of: (id: number) => NarratorRequest): Promise<NarratorAnswer> =>
    new Promise((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
      port.postMessage(of(id));
    });
  /** The bytes that answer the request of `of`, a file of a prebuilt voice; null when the build no longer needs
   * it. */
  const file = async (of: (id: number) => NarratorRequest): Promise<Uint8Array | null | undefined> => {
    const answer = await ask(of);
    if (answer.kind === "dropped") return null;
    if (answer.kind !== "bytes") throw new Error(`the narrator answered ${answer.kind} to a read`);
    return answer.bytes;
  };
  return {
    workers: (family) => (family === "phonon" ? workers.phonon : workers.aulaVoice),
    speak: async (sentence, language, voice) => {
      const answer = await ask((id) => ({ kind: "speak", id, voice, sentence, language }));
      if (answer.kind === "dropped") return null;
      if (answer.kind !== "speech") throw new Error(`the narrator answered ${answer.kind} to a speech`);
      return answer.speech;
    },
    read: (hash, voice) => file((id) => ({ kind: "read", id, voice, hash })),
    times: async (video, voice) => {
      const bytes = await file((id) => ({ kind: "times", id, voice, video }));
      if (bytes == null) return null;
      const times = readVideoTimes(new TextDecoder().decode(bytes));
      return "refused" in times ? fault(`${video}: ${times.refused}`, "build the site again") : times.value;
    },
  };
}
