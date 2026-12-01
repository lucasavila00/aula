// The messages between the page and the narrator workers (worker.ts, tiny-voca-worker.ts).

import type { Speech } from "../capabilities.ts";

/** Page to worker: speak `text` at `speed`. */
export interface SpeakRequest {
  id: number;
  text: string;
  speed: number;
}

/** Worker to page: the answer to request `id`, an error that no code of the worker handled (the
 * page stops with it), or the step that the narrator does now ("" when it does nothing that the
 * page must show). */
export type WorkerMessage =
  | ({ kind: "speech"; id: number } & Speech)
  | { kind: "error"; message: string; stack: string }
  | { kind: "status"; text: string };

/** The message of `reason`: a rejection that no code of the worker handled. */
export function errorMessage(reason: unknown): WorkerMessage {
  if (reason instanceof Error) return { kind: "error", message: reason.message, stack: reason.stack ?? "" };
  return { kind: "error", message: String(reason), stack: "" };
}
