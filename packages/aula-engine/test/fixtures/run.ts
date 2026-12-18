// Loading the engine of a test's capabilities bag: the tests of aula-engine take the bag for
// every function that uses the engine.
import type { Capabilities } from "@beff/diy";

import type { AssetsCapability } from "../../src/files.ts";
import { getEngineMemoized } from "../../src/load.ts";
import type { RunStorageCapability } from "../../src/run-storage.ts";

/** Loads the engine of `capabilities`, so its sync functions can read it with `getEngine`. */
export async function loadTestEngine(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<void> {
  await getEngineMemoized(capabilities);
}
