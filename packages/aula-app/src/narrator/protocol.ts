// The messages between the build (src/build/) and the page's narrator (serve.ts), on the port that
// the page gives to the build task. The build asks for the speech of a cue (its clock too); the
// page runs each request as a cue task on the worker pool.

import type { NarrationLanguage, Voice } from "@beff/aula-core";
import type { TextCue } from "@beff/aula-narration";

import type { Speech } from "../capabilities.ts";

/** How far the narrator's load is: `start`, the first request went to the pool (a worker loads the
 * engine and the model); `ready`, its answer came. The page's splash shows it (the page itself
 * knows the progress of the weight file's download). */
export type NarratorProgress = { kind: "start" } | { kind: "ready" };

/** Build to page: speak `words` (the words of a cue) with `voice`. */
export interface SpeakRequest {
  id: number;
  words: readonly string[];
  /** The voice that speaks the cue. */
  voice: Voice;
  /** The language of the video of the cue (#1429). */
  language?: NarrationLanguage | undefined;
  /** The text of the cue (`plain`, `sentences` and `sentencePause`). */
  text: TextCue;
}

/** Page to build: the answer to request `id` (a speech), or the error of a cue (the app stops with
 * it). */
export type NarratorAnswer =
  | ({ kind: "speech"; id: number } & Speech)
  | { kind: "error"; message: string; stack: string }
  /** The build no longer needs request `id`: it asked for a cue of another voice since. */
  | { kind: "dropped"; id: number };
