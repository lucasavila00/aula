// The capabilities of the user's code, as the CLI entry makes them (cli.ts): the module hooks of
// the CLI, registered on the first import of a test of this worker, and the source maps of the
// bundles of one bag.
import { Capabilities } from "@beff/diy";
import { Lazy, memoryStorage } from "aula-engine";
import { sourceMaps } from "aula-video";

import type { LoadUserModuleCapability, SourceMapsCapability } from "../src/capabilities.ts";
import { loadUserModule } from "../src/load-user.ts";

const userModules = loadUserModule({ runStorage: memoryStorage() });

/** `loadUserModule` and new `sourceMaps`. */
export const userCode = (): Capabilities<LoadUserModuleCapability | SourceMapsCapability> =>
  Capabilities.create<LoadUserModuleCapability | SourceMapsCapability>({
    loadUserModule: userModules,
    sourceMaps: sourceMaps(),
  });
