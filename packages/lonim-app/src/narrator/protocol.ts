// The messages between the page and the narrator worker (worker.ts).

import type { Speech } from "../capabilities.ts";

/** Page to worker: speak `text` at `speed`. */
export interface SpeakRequest {
  id: number;
  text: string;
  speed: number;
}

/** Worker to page: the answer to request `id`, the model's loading progress, or a failure. */
export type WorkerMessage =
  | ({ kind: "speech"; id: number } & Speech)
  | { kind: "failed"; id: number; error: string }
  | { kind: "loading"; text: string };
