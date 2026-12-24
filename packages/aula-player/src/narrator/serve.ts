// The page's narrator for the build (narrator/port.ts is the build's side): it answers each request
// of the build on the port, with a speech task on the worker pool (sentence-task.ts of aula-voice) or with
// a file of a prebuilt voice, in the order of their answers. A request that fails is posted to the build
// as an error, which stops the app with it; a failure of the pool itself goes up to the page's error
// handler.
//
// The build asks for the speech of one voice. A request of another voice means that the viewer chose
// it: the requests of the old voice stop (a waiting task leaves the queue, a running one stops
// its worker), and their answer is `dropped`. So the new voice does not wait for them.

import type { NarrationLanguage } from "@beff/aula";
import type { Sentence, SentenceSpeech } from "aula-engine";
import { PoolFailure } from "aula-project";

import type { NarratorAnswer, NarratorProgress, NarratorRequest } from "./protocol.ts";

/** The narrator of the page. */
export interface PageVoice {
  /** The speech of `sentence`, from a task on the pool. */
  speak(sentence: Sentence, language: NarrationLanguage, voice: string, signal: AbortSignal): Promise<SentenceSpeech>;
  /** The bytes of the final sound of a prebuilt voice with the name `hash`, from the host of the page. */
  read(hash: string): Promise<Uint8Array<ArrayBuffer>>;
  /** The bytes of the file of the times of the video `video` by the prebuilt voice `voice`, from the host of the
   * page. */
  times(video: string, voice: string): Promise<Uint8Array<ArrayBuffer>>;
}

/** The message of a failed request. */
const failure = (error: Error): NarratorAnswer => ({ kind: "error", message: error.message, stack: error.stack ?? "" });

/** Answers the requests of the build on `port` with `voice`. `progress` gets `start` with the first
 * request of a speech and `ready` with its answer (the splash shows them). */
export function serveNarrator(port: MessagePort, voice: PageVoice, progress: (report: NarratorProgress) => void): void {
  let first = true;
  const post = (answer: NarratorAnswer, transfer: Transferable[]): void => {
    port.postMessage(answer, transfer);
  };
  /** The requests in progress, with their voice. */
  const pending = new Map<number, { voice: string; stop: AbortController }>();
  port.addEventListener("message", (event: MessageEvent<NarratorRequest>) => {
    const request = event.data;
    const { id, voice: spoken } = request;
    // The times are no speech: the splash waits for the first speech.
    const opening = first && request.kind !== "times";
    if (opening) first = false;
    if (opening) progress({ kind: "start" });
    for (const other of pending.values()) if (other.voice !== spoken) other.stop.abort();
    const stop = new AbortController();
    pending.set(id, { voice: spoken, stop });
    const answer = async (): Promise<void> => {
      try {
        if (request.kind !== "speak") {
          const bytes = await (request.kind === "read" ? voice.read(request.hash) : voice.times(request.video, spoken));
          post({ kind: "bytes", id, bytes }, [bytes.buffer]);
        } else {
          const speech = await voice.speak(request.sentence, request.language, spoken, stop.signal);
          post({ kind: "speech", id, speech }, [speech.samples.buffer]);
        }
      } catch (error: unknown) {
        if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
        pending.delete(id);
        if (stop.signal.aborted) post({ kind: "dropped", id }, []);
        else post(failure(error), []);
        return;
      }
      pending.delete(id);
      if (stop.signal.aborted) post({ kind: "dropped", id }, []);
      else if (opening) progress({ kind: "ready" });
    };
    void answer();
  });
  port.start();
}
