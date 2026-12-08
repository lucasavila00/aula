// The page's narrator for the build (narrator/port.ts is the build's side): it answers each request
// of the build on the port with a cue task on the worker pool (cue-task.ts of @beff/aula-narration),
// in the order of the requests' answers. A cue that fails is posted to the build as an error,
// which stops the app with it.

import type { Timing } from "@beff/aula-narration";

import type { Speech } from "../capabilities.ts";
import type { NarratorAnswer, NarratorProgress, SpeakRequest } from "./protocol.ts";

/** The narrator of the page: each call is a cue task on the pool. */
export interface PageVoice {
  speak(words: readonly string[]): Promise<Speech>;
  time(words: readonly string[]): Promise<Timing>;
}

/** The message of a failed cue. */
function failure(reason: unknown): NarratorAnswer {
  if (reason instanceof Error) return { kind: "error", message: reason.message, stack: reason.stack ?? "" };
  return { kind: "error", message: String(reason), stack: "" };
}

/** Answers the requests of the build on `port` with `voice`. `progress` gets `start` with the first
 * request and `ready` with its answer (the splash shows them). */
export function serveNarrator(port: MessagePort, voice: PageVoice, progress: (report: NarratorProgress) => void): void {
  let first = true;
  const post = (answer: NarratorAnswer, transfer: Transferable[] = []): void => {
    port.postMessage(answer, transfer);
  };
  port.addEventListener("message", (event: MessageEvent<SpeakRequest>) => {
    const { id, kind, words } = event.data;
    const opening = first;
    first = false;
    if (opening) progress({ kind: "start" });
    const answered =
      kind === "time"
        ? voice.time(words).then((timing) => {
            post({ kind: "timing", id, ...timing });
          })
        : voice.speak(words).then((speech) => {
            post({ kind: "speech", id, ...speech }, [speech.samples.buffer]);
          });
    void answered.then(
      () => {
        if (opening) progress({ kind: "ready" });
      },
      (reason: unknown) => {
        post(failure(reason));
      },
    );
  });
  port.start();
}
