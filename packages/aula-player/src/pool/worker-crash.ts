// The crash of a worker of the pool, for the page (`describe` of the worker side): the engine's
// diagnostic of the error (`diagnosticOf`, as in Node), at the place of its first frame, with its
// causes. The worker loads the engine for it when no task has loaded it yet. When the engine
// cannot load (that is often the crash itself), the crash has the stack as the browser wrote it.

import { attempt } from "aula-project";
import { diagnosticOf, type Host, loadEngine } from "aula-engine";
import { plainFrames } from "aula-video";

import { type Crash, crashOf, diagnosticCrash } from "../crash.ts";

/** The frames of the worker's scripts, each named by its URL. */
const HOST: Host = { frames: plainFrames, name: (file) => file, exists: () => true };

/** The crash of `error`, an error that no code of the worker handled. */
export async function workerCrash(error: unknown): Promise<Crash> {
  const loaded = await attempt(loadEngine());
  return loaded._tag === "Right" ? diagnosticCrash(diagnosticOf(error, "", HOST)) : crashOf(error, null);
}
