// The page starts the narrator worker in the browser (aula-voice-worker.ts: aula-voice on aula's
// engine) once the build worker has loaded the engine. It gives the worker a port to the build
// worker (src/build/): the build worker asks it for speech on that port (port.ts), and the worker
// posts its answers and its unhandled errors there. The weight file is not the worker's to
// download: the page has been downloading it since the first byte of its HTML, so it gives the
// worker the bytes when they are here (a second message, with the buffer transferred).
// The page gets the worker's reports of its load (`NarratorProgress`, for the splash), and its
// `error` event: an error that the worker threw, or a worker that did not load. That stops the
// app: the listener throws it to the page's error handler (crash.ts).

import { ForeignError, placeStack } from "../crash.ts";
import type { NarratorProgress, NarratorStart, NarratorWeights } from "./protocol.ts";

/** Starts the narrator worker that `make` makes, and gives back the port to give to the build
 * worker. `weights` is the page's download of the weight file: the worker gets the bytes when it
 * ends (a failed download goes up to the page's error handler). `progress` gets each report of
 * the worker's load (the splash shows it). */
export function narratorWorker(
  make: () => Worker,
  weights: Promise<Uint8Array<ArrayBuffer>>,
  progress: (report: NarratorProgress) => void,
): MessagePort {
  const worker = make();
  worker.addEventListener("message", (event: MessageEvent<NarratorProgress>) => {
    progress(event.data);
  });
  worker.addEventListener("error", (event) => {
    event.preventDefault();
    worker.terminate();
    throw new ForeignError(
      `the narrator stopped: ${event.message || "its worker did not load"}`,
      placeStack(event.filename, event.lineno, event.colno),
    );
  });
  const channel = new MessageChannel();
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  worker.postMessage({ port: channel.port1 } satisfies NarratorStart, [channel.port1]);
  void weights.then((bytes) => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
    worker.postMessage({ weights: bytes.buffer } satisfies NarratorWeights, [bytes.buffer]);
  });
  return channel.port2;
}
