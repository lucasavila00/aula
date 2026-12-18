// The one way to open an aula run. The global and `runEngine()` live in `aula-engine` (ADR 18);
// this module only loads the engine from the capabilities and hands it to the open run.
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  getEngineMemoized,
  openRun,
  runEngine,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";

/** Opens an aula run on the engine and the MathJax of `capabilities` (it awaits an `async`
 * MathJax before it opens): the authoring API (`m.*`) and the run functions (`readChapter`,
 * `checkChapter`, `renderChapter`, …) work only while it is open. Close it with `await using run = await videoRun(capabilities)`. A run inside a run of the
 * same engine is permitted; a run of another engine while one is open is a fault. */
export async function videoRun(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | TexCapability>,
): Promise<AsyncDisposable> {
  const given = await getEngineMemoized(capabilities);
  return await openRun(capabilities, given);
}

/** The functions of the engine of the open run. */
export const engine = (): ReturnType<typeof runEngine>["engine"] => runEngine().engine;
