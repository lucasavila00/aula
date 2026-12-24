// The narrator of the build (src/build/): the page's narrator, over the port that the page gives
// to the build task. The build posts each request on the port, and the page posts the answers
// there (serve.ts): it runs each speech as a task on the worker pool, and reads each part of a final sound of a prebuilt voice
// from the host. An error of the narrator stops the app: the port's listener throws it to the error handler of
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
  /** What takes the bytes of each read that is in work. */
  const streams = new Map<number, (bytes: Uint8Array) => void>();
  port.addEventListener("message", (event: MessageEvent<NarratorAnswer>) => {
    const message = event.data;
    // A request that failed: it goes up to the error handler, which stops the app.
    if (message.kind === "error") {
      port.close();
      throw new ForeignError(`the narrator stopped: ${message.message}`, message.stack);
    }
    if (message.kind === "part") {
      streams.get(message.id)?.(message.bytes);
      return;
    }
    const request = waiting.get(message.id);
    waiting.delete(message.id);
    streams.delete(message.id);
    request?.(message);
  });
  port.start();
  const post = (request: NarratorRequest): void => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
    port.postMessage(request);
  };
  /** Posts the request that `of` gives for its id, and waits for its answer. */
  const ask = (of: (id: number) => NarratorRequest): Promise<NarratorAnswer> =>
    new Promise((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      post(of(id));
    });
  return {
    workers: (family) => (family === "phonon" ? workers.phonon : workers.aulaVoice),
    speak: async (sentence, language, voice) => {
      const answer = await ask((id) => ({ kind: "speak", id, voice, sentence, language }));
      if (answer.kind === "dropped") return null;
      if (answer.kind !== "speech") throw new Error(`the narrator answered ${answer.kind} to a speech`);
      return answer.speech;
    },
    read: async (voice, request, signal, take) => {
      const answer = await ask((id) => {
        streams.set(id, take);
        signal.addEventListener("abort", () => {
          if (streams.delete(id)) post({ kind: "stop", id });
        });
        return { kind: "read", id, voice, ...request };
      });
      if (answer.kind !== "end" && answer.kind !== "dropped")
        throw new Error(`the narrator answered ${answer.kind} to a read`);
    },
    times: async (video, voice) => {
      const answer = await ask((id) => ({ kind: "times", id, voice, video }));
      if (answer.kind === "dropped") return null;
      if (answer.kind !== "bytes") throw new Error(`the narrator answered ${answer.kind} to the times`);
      const times = readVideoTimes(new TextDecoder().decode(answer.bytes));
      return "refused" in times ? fault(`${video}: ${times.refused}`, "build the site again") : times.value;
    },
  };
}
