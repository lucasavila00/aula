// The crash of a worker of the pool, for the page (`describe` of the worker side): with the engine
// loaded, the engine's diagnostic of the error (`diagnosticOf`, as in Node), at the place of its
// first frame, with its causes. A worker whose engine did not load gives the stack as the browser
// wrote it: with no engine there is nothing to read it.

import { diagnosticOf, engineLoaded, type Host } from "aula-engine";
import { plainFrames } from "aula-video";

import { type Crash, crashOf, diagnosticCrash } from "../crash.ts";

/** The frames of the worker's scripts, each named by its URL. */
const HOST: Host = { frames: plainFrames, name: (file) => file, exists: () => true };

/** The crash of `error`, an error that no code of the worker handled. */
export function workerCrash(error: unknown): Crash {
  return engineLoaded() ? diagnosticCrash(diagnosticOf(error, "", HOST)) : crashOf(error, null);
}
