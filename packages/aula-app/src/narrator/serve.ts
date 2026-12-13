// The page's narrator for the build (narrator/port.ts is the build's side): it answers each request
// of the build on the port with a cue task on the worker pool (cue-task.ts of @beff/aula-narration),
// in the order of their answers. A cue that fails is posted to the build as an error, which stops
// the app with it; a failure of the pool itself goes up to the page's error handler.
//
// The build asks for the cues of one voice. A request of another voice means that the viewer chose
// it: the requests of the old voice stop (a waiting cue task leaves the queue, a running one stops
// its worker), and their answer is `dropped`. So the cues of the new voice do not wait for them.

import type { NarrationLanguage, Voice } from "@beff/aula-core";
import type { TextCue } from "@beff/aula-narration";
import { attempt } from "@beff/aula-video/pool";

import type { Speech } from "../capabilities.ts";
import type { NarratorAnswer, NarratorProgress, SpeakRequest } from "./protocol.ts";

/** The narrator of the page: each call is a cue task on the pool. */
export interface PageVoice {
  speak(
    words: readonly string[],
    voice: Voice,
    language: NarrationLanguage | undefined,
    text: TextCue,
    signal: AbortSignal,
  ): Promise<Speech>;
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
  /** The requests in progress, with their voice. */
  const pending = new Map<number, { voice: Voice; stop: AbortController }>();
  port.addEventListener("message", (event: MessageEvent<SpeakRequest>) => {
    const { id, words, voice: spoken, language, text } = event.data;
    const opening = first;
    first = false;
    if (opening) progress({ kind: "start" });
    for (const request of pending.values()) if (request.voice !== spoken) request.stop.abort();
    const stop = new AbortController();
    pending.set(id, { voice: spoken, stop });
    const answered = voice.speak(words, spoken, language, text, stop.signal).then((speech) => {
      post({ kind: "speech", id, ...speech }, [speech.samples.buffer]);
    });
    void attempt(answered).then((result) => {
      pending.delete(id);
      if (stop.signal.aborted) post({ kind: "dropped", id });
      else if (result._tag === "Left") post(failure(result.left));
      else if (opening) progress({ kind: "ready" });
    });
  });
  port.start();
}
