// The crash of a worker of the pool, for the page (`describe` of the worker side): the engine's
// diagnostic of the error (`diagnosticOf`, as in Node), at the place of its first frame, with its
// causes. The worker makes its engine for it when no task has made it yet. When the engine
// cannot load (that is often the crash itself), the crash has the stack as the browser wrote it.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  diagnosticOf,
  getEngineMemoized,
  type Host,
  type RunStorageCapability,
  settled,
} from "aula-engine";
import { plainFrames } from "aula-video";

import { type Crash, crashOf, diagnosticCrash } from "../crash.ts";

/** The crash of `error`, an error that no code of the worker handled, with the engine of the
 * worker. */
export async function workerCrash(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  error: unknown,
): Promise<Crash> {
  const loaded = await settled(Promise.resolve().then(() => getEngineMemoized(capabilities)));
  if (loaded._tag === "Left") return crashOf(error, null);
  // The host of the worker's scripts: each frame named by its URL.
  const host: Host = { frames: await plainFrames(capabilities), name: (file) => file, exists: () => true };
  return diagnosticCrash(diagnosticOf(capabilities, error, "", host));
}
