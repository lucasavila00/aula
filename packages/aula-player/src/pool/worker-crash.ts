// The crash of a worker of the pool, for the page (`describe` of the worker side): the engine's
// diagnostic of the error (`diagnosticOf`, as in Node), at the place of its first frame, with its
// causes. The worker makes its engine for it when no task has made it yet. When the engine
// cannot load (that is often the crash itself), the crash has the stack as the browser wrote it.

import { attempt } from "aula-project";
import { diagnosticOf, type EngineClient, type Host } from "aula-engine";
import { plainFrames } from "aula-video";

import { type Crash, crashOf, diagnosticCrash } from "../crash.ts";

/** The host of the worker's scripts: each frame named by its URL. */
const hostOf = (engine: EngineClient): Host => ({
  frames: plainFrames(engine),
  name: (file) => file,
  exists: () => true,
});

/** The crash of `error`, an error that no code of the worker handled, with the engine of the
 * worker (`getEngine`). */
export async function workerCrash(getEngine: () => Promise<EngineClient>, error: unknown): Promise<Crash> {
  const loaded = await attempt(getEngine());
  if (loaded._tag === "Left") return crashOf(error, null);
  const engine = loaded.right;
  return diagnosticCrash(diagnosticOf(engine, error, "", hostOf(engine)));
}
