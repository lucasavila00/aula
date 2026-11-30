// The messages between the page and the narrator worker (narrator-worker.ts): Kokoro v1.0 on
// WebGPU, in its own thread so the page keeps playing while it speaks.

import type { WordTime } from "../align.ts";

/** Page to worker: speak `text` at `speed`. */
export interface SpeakRequest {
  id: number;
  text: string;
  speed: number;
}

/** Worker to page: the answer to request `id`, the model's loading progress, or a failure. */
export type WorkerMessage =
  | { kind: "speech"; id: number; samples: Float32Array; words: WordTime[] }
  | { kind: "failed"; id: number; error: string }
  | { kind: "loading"; text: string };
