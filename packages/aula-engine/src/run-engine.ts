// The catalog of the engine of a run. The global of the open run is private to `@beff/aula`.
import type { Capabilities } from "@beff/diy";

import type { AssetsCapability } from "./files.ts";
import { getEngineMemoized } from "./load.ts";
import type { NarrationCatalog } from "./generated/site.ts";
import type { RunStorageCapability } from "./run-storage.ts";

/** The catalog of the engine of the run. */
export async function getCatalogMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<NarrationCatalog> {
  return (await getEngineMemoized(capabilities)).catalog;
}
