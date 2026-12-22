// The crash of a worker of the pool, for the page (`describe` of the worker side): the engine's
// diagnostic of the error (`diagnosticOf`, as in a command), at the place of its first frame, with its
// causes. The worker makes its engine for it when no task has made it yet. When the engine
// cannot load (that is often the crash itself), the crash has the stack as the browser wrote it.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type Diagnostic,
  diagnosticOf,
  getEngineMemoized,
  type Host,
  type Location,
  type RunStorageCapability,
  settled,
} from "aula-engine";
import { plainFrames } from "aula-video";
import { type Crash, crashOf, FileError } from "aula-ui/crash";

const at = (place: Location): string => `${place.file}:${String(place.line)}:${String(place.col)}`;

/** The crash of `d`, the engine's diagnostic of an error: its message (with its causes), its
 * place, and its place and the frames under it as the stack. */
export function diagnosticCrash(d: Diagnostic): Crash {
  const place = d.location == null ? null : at(d.location);
  const frames = d.stack.map((frame) =>
    frame.function === "" ? `at ${at(frame.location)}` : `at ${frame.function} (${at(frame.location)})`,
  );
  return { message: d.message, place, stack: place == null ? frames : [`at ${place}`, ...frames] };
}

/** The crash of `error`, an error that no code of the worker handled, with the engine of the
 * worker. */
export async function workerCrash(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  error: unknown,
): Promise<Crash> {
  // A file of the player that did not load: the page needs its class, and it has no frame of aula.
  if (error instanceof FileError) return crashOf(error, null);
  const loaded = await settled(Promise.resolve().then(() => getEngineMemoized(capabilities)));
  if (loaded._tag === "Left") return crashOf(error, null);
  // The host of the worker's scripts: each frame named by its URL.
  const host: Host = { frames: await plainFrames(capabilities), name: (file) => file, exists: () => true };
  return diagnosticCrash(diagnosticOf(capabilities, error, "", host));
}
