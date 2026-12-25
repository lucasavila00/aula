// The narrator of the build (src/build/): the page's narrator, over the port that the page gives
// to the build task. The build posts each request on the port, and the page posts the answers
// there (serve.ts): it runs each speech as a task on the worker pool. An error of the narrator stops the app: the port's listener throws it to the error handler of
// the build's worker, which gives it to the page.

import type { SentenceSpeech } from "aula-engine";
import type { VoiceLike } from "aula-project";
import { ForeignError } from "aula-ui/crash";

import type { NarratorAnswer, NarratorRequest } from "./protocol.ts";

/** The narrator at the other end of `port`. */
export function portNarrator(port: MessagePort): VoiceLike["speak"] {
  let next = 0;
  /** The requests that wait for their answer: each one resolves its promise. */
  const waiting = new Map<number, (speech: SentenceSpeech) => void>();
  port.addEventListener("message", (event: MessageEvent<NarratorAnswer>) => {
    const message = event.data;
    // A request that failed: it goes up to the error handler, which stops the app.
    if (message.kind === "error") {
      port.close();
      throw new ForeignError(`the narrator stopped: ${message.message}`, message.stack);
    }
    waiting.get(message.id)?.(message.speech);
    waiting.delete(message.id);
  });
  port.start();
  return (sentence, language) =>
    new Promise((resolve) => {
      const request: NarratorRequest = { id: next++, sentence, language };
      waiting.set(request.id, resolve);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
      port.postMessage(request);
    });
}
