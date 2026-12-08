// The messages between the build (src/build/) and the page's narrator (serve.ts), on the port that
// the page gives to the build task. The build asks for the clock and the speech of a cue; the page
// runs each request as a cue task on the worker pool.

import type { Voice } from "@beff/aula-core";
import type { TextCue, Timing } from "@beff/aula-narration";

import type { Speech } from "../capabilities.ts";

/** How far the narrator's load is: `start`, the first request went to the pool (a worker loads the
 * engine and the model); `ready`, its answer came. The page's splash shows it (the page itself
 * knows the progress of the weight file's download). */
export type NarratorProgress = { kind: "start" } | { kind: "ready" };

/** Build to page: speak `words` (the words of a cue) with `voice`, or give their clock with no
 * audio (`time`). */
export interface SpeakRequest {
  id: number;
  kind: "speak" | "time";
  words: readonly string[];
  /** The voice that speaks the cue. */
  voice: Voice;
  /** The text of the cue for a voice that reads text (`plain` and `sentences`). */
  text: TextCue;
}

/** Page to build: the answer to request `id` (a speech or a clock), or the error of a cue (the app
 * stops with it). */
export type NarratorAnswer =
  | ({ kind: "speech"; id: number } & Speech)
  | ({ kind: "timing"; id: number } & Timing)
  | { kind: "error"; message: string; stack: string }
  /** The build no longer needs request `id`: it asked for a cue of another voice since. */
  | { kind: "dropped"; id: number };
