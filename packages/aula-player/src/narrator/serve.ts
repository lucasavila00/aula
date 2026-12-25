// The page's narrator for the build (narrator/port.ts is the build's side): it answers each request
// of the build on the port, with a speech task on the worker pool (sentence-task.ts of aula-voice), in the order of their answers. A request that fails is posted to the build
// as an error, which stops the app with it; a failure of the pool itself goes up to the page's error
// handler.

import type { NarrationLanguage } from "@beff/aula";
import type { Sentence, SentenceSpeech } from "aula-engine";
import { PoolFailure } from "aula-project";

import type { NarratorAnswer, NarratorProgress, NarratorRequest } from "./protocol.ts";

/** The narrator of the page. */
export interface PageVoice {
  /** The speech of `sentence`, from a task on the pool. */
  speak(sentence: Sentence, language: NarrationLanguage): Promise<SentenceSpeech>;
}

/** Answers the requests of the build on `port` with `voice`. `progress` gets `start` with the first
 * request of a speech and `ready` with its answer (the splash shows them). */
export function serveNarrator(port: MessagePort, voice: PageVoice, progress: (report: NarratorProgress) => void): void {
  let first = true;
  const post = (answer: NarratorAnswer, transfer: Transferable[]): void => {
    port.postMessage(answer, transfer);
  };
  port.addEventListener("message", (event: MessageEvent<NarratorRequest>) => {
    const { id, sentence, language } = event.data;
    const opening = first;
    first = false;
    if (opening) progress("start");
    const answer = async (): Promise<void> => {
      try {
        const speech = await voice.speak(sentence, language);
        post({ kind: "speech", id, speech }, [speech.samples.buffer]);
      } catch (error: unknown) {
        if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
        post({ kind: "error", message: error.message, stack: error.stack ?? "" }, []);
        return;
      }
      if (opening) progress("ready");
    };
    void answer();
  });
  port.start();
}
