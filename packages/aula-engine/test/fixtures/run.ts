// A run for the tests of aula-engine: the engine of the bag, open for the test, with Node's
// MathJax capability (which loads at the first formula).
import { Capabilities } from "@beff/diy";

import type { AssetsCapability } from "../../src/files.ts";
import { getEngineMemoized } from "../../src/load.ts";
import { requireTex } from "../../src/node.ts";
import { openRun } from "../../src/run-engine.ts";
import type { RunStorageCapability } from "../../src/run-storage.ts";
import type { TexCapability } from "../../src/tex.ts";

/** Opens a run on `capabilities` for a test. */
export async function openTestRun(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<AsyncDisposable> {
  const given = await getEngineMemoized(capabilities);
  const withTex = Capabilities.extend(capabilities, Capabilities.create<TexCapability>({ tex: { sync: requireTex } }));
  return await openRun(withTex, given);
}
