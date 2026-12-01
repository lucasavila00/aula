// The messages between the page and the narrator worker (worker.ts).

import type { Speech } from "../capabilities.ts";

/** Page to worker: speak `text` at `speed`. */
export interface SpeakRequest {
  id: number;
  text: string;
  speed: number;
}

/** Worker to page: the answer to request `id`, a failure, or the step that the narrator does
 * now ("" when it does nothing that the page must show). */
export type WorkerMessage =
  | ({ kind: "speech"; id: number } & Speech)
  | { kind: "failed"; id: number; error: string }
  | { kind: "status"; text: string };
