// The messages of a narrator worker (aula-voice-worker.ts). The page starts a
// narrator worker and posts it two messages: a port to the build worker (src/build/), and, when
// its download ends, aula-voice's weight file. Then the build worker and the narrator worker talk
// on that port, not through the page.

import type { Timing } from "@beff/aula-narration";

import type { Speech } from "../capabilities.ts";

/** Page to narrator worker, its first message: the port to the build worker. */
export interface NarratorStart {
  port: MessagePort;
}

/** Page to narrator worker, its second message: the bytes of aula-voice's weight file, which the
 * page downloads from the first byte of its HTML, in parallel with the engine. */
export interface NarratorWeights {
  weights: ArrayBuffer;
}

/** Narrator worker to page: how far the narrator's load is. `start`: the weight file is here and
 * the model and its first clock and speech run; `ready`: the first request can come. The page's
 * splash shows it (the page itself knows the progress of the weight file's download). */
export type NarratorProgress = { kind: "start" } | { kind: "ready" };

/** Build worker to narrator worker, on the port: speak `words` (the words of a cue), or give
 * their clock with no audio (`time`). */
export interface SpeakRequest {
  id: number;
  kind: "speak" | "time";
  words: readonly string[];
}

/** Narrator worker to build worker, on the port: the answer to request `id` (a speech or a
 * clock), or an error that no code of the worker handled (the app stops with it). */
export type WorkerMessage =
  | ({ kind: "speech"; id: number } & Speech)
  | ({ kind: "timing"; id: number } & Timing)
  | { kind: "error"; message: string; stack: string };

/** The message of `reason`: a rejection that no code of the worker handled. */
function errorMessage(reason: unknown): WorkerMessage {
  if (reason instanceof Error) return { kind: "error", message: reason.message, stack: reason.stack ?? "" };
  return { kind: "error", message: String(reason), stack: "" };
}

/** The scope of a narrator worker (`self`): the page's message and the worker's own errors. */
interface NarratorScope {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<Partial<NarratorStart> & Partial<NarratorWeights>>) => void,
  ): void;
  addEventListener(type: "unhandledrejection", listener: (event: PromiseRejectionEvent) => void): void;
}

/** The side of a narrator worker: the port to the build worker, and the weight file, once the page
 * gives them. */
export interface NarratorEndpoint {
  /** The bytes of the weight file, when the page's download ends. */
  weights: Promise<Uint8Array>;
  /** Posts `message` to the build worker. Before the port comes, it waits. */
  post: (message: WorkerMessage, transfer?: Transferable[]) => void;
  /** Calls `speak` with each request of the build worker. */
  requests: (speak: (request: SpeakRequest) => void) => void;
}

/** The endpoint of the narrator worker of `scope`. Its one handler: a rejection that no code
 * handles goes to the build worker, which stops the app with it. An error that the worker throws
 * reaches the page as the worker's `error` event. */
export function narratorEndpoint(scope: NarratorScope): NarratorEndpoint {
  let port: MessagePort | null = null;
  /** The messages before the port: an error. */
  const early: WorkerMessage[] = [];
  let speak: ((request: SpeakRequest) => void) | null = null;
  const post = (message: WorkerMessage, transfer: Transferable[] = []): void => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
    if (port) port.postMessage(message, transfer);
    else early.push(message);
  };
  scope.addEventListener("unhandledrejection", (event) => {
    post(errorMessage(event.reason));
  });
  const weights = Promise.withResolvers<Uint8Array>();
  scope.addEventListener("message", (event) => {
    const { port: given, weights: bytes } = event.data;
    if (bytes) {
      weights.resolve(new Uint8Array(bytes));
      return;
    }
    if (!given) throw new Error("the narrator worker got a message with no port and no weights");
    port = given;
    given.addEventListener("message", (request: MessageEvent<SpeakRequest>) => {
      if (!speak) throw new Error("the narrator worker got a request before its listener");
      speak(request.data);
    });
    given.start();
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
    for (const message of early.splice(0)) given.postMessage(message);
  });
  return {
    weights: weights.promise,
    post,
    requests: (listener) => {
      speak = listener;
    },
  };
}
