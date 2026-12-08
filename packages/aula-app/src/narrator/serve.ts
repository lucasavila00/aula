// The page's narrator for the build (narrator/port.ts is the build's side): it answers each request
// of the build on the port with a cue task on the worker pool (cue-task.ts of @beff/aula-narration),
// in the order of their answers. A cue that fails is posted to the build as an error, which stops
// the app with it; a failure of the pool itself goes up to the page's error handler.

import type { Voice } from "@beff/aula-core";
import type { TextCue, Timing } from "@beff/aula-narration";
import { attempt } from "@beff/aula-project/pool";

import type { Speech } from "../capabilities.ts";
import type { NarratorAnswer, NarratorProgress, SpeakRequest } from "./protocol.ts";

/** The narrator of the page: each call is a cue task on the pool. */
export interface PageVoice {
  speak(words: readonly string[], voice: Voice, text: TextCue): Promise<Speech>;
  time(words: readonly string[], voice: Voice, text: TextCue): Promise<Timing>;
}

/** The message of a failed cue. */
const failure = (error: Error): NarratorAnswer => ({ kind: "error", message: error.message, stack: error.stack ?? "" });

/** Answers the requests of the build on `port` with `voice`. `progress` gets `start` with the first
 * request and `ready` with its answer (the splash shows them). */
export function serveNarrator(port: MessagePort, voice: PageVoice, progress: (report: NarratorProgress) => void): void {
  let first = true;
  const post = (answer: NarratorAnswer, transfer: Transferable[] = []): void => {
    port.postMessage(answer, transfer);
  };
  port.addEventListener("message", (event: MessageEvent<SpeakRequest>) => {
    const { id, kind, words, voice: spoken, text } = event.data;
    const opening = first;
    first = false;
    if (opening) progress({ kind: "start" });
    const answered =
      kind === "time"
        ? voice.time(words, spoken, text).then((timing) => {
            post({ kind: "timing", id, ...timing });
          })
        : voice.speak(words, spoken, text).then((speech) => {
            post({ kind: "speech", id, ...speech }, [speech.samples.buffer]);
          });
    void attempt(answered).then((result) => {
      if (result._tag === "Left") post(failure(result.left));
      else if (opening) progress({ kind: "ready" });
    });
  });
  port.start();
}
