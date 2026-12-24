// The messages between the build (src/build/) and the page's narrator (serve.ts), on the port that
// the page gives to the build task. The build asks for the speech of a sentence: the page runs the request
// as a task on the worker pool.

import type { NarrationLanguage } from "@beff/aula";
import type { Sentence, SentenceSpeech } from "aula-engine";

/** How far the narrator's load is: `start`, the first request went to the pool (a worker loads the
 * engine and the model); `ready`, its answer came. The page's splash shows it (the page itself
 * knows the progress of the weight file's download). */
export type NarratorProgress = { kind: "start" } | { kind: "ready" };

/** Build to page: speak `sentence` with `voice`. */
export interface NarratorRequest {
  kind: "speak";
  id: number;
  voice: string;
  sentence: Sentence;
  language: NarrationLanguage;
}

/** Page to build: the answer to request `id`, or the error of a request (the app stops with it). */
export type NarratorAnswer =
  | { kind: "speech"; id: number; speech: SentenceSpeech }
  | { kind: "error"; message: string; stack: string }
  /** The build no longer needs request `id`: it asked for another voice since. */
  | { kind: "dropped"; id: number };
