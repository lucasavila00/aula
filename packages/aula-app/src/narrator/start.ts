// The page starts the narrator worker in the browser (aula-voice-worker.ts: aula-voice on aula's
// engine) when it opens, so that its download runs while the page loads and builds the project.
// It gives the worker a port to the build worker (src/build/): the build worker asks it for
// speech on that port (port.ts), and the worker posts its answers and its unhandled errors there.
// The page gets the worker's reports of its load (`NarratorProgress`, for the splash), and its
// `error` event: an error that the worker threw, or a worker that did not load. That stops the
// app: the listener throws it to the page's error handler (crash.ts).

import { ForeignError, placeStack } from "../crash.ts";
import type { NarratorProgress, NarratorStart } from "./protocol.ts";

/** Starts the narrator worker that `make` makes, and gives back the port to give to the build
 * worker. `progress` gets each report of the worker's load (the splash shows it). */
export function narratorWorker(make: () => Worker, progress: (report: NarratorProgress) => void): MessagePort {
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
  return channel.port2;
}
