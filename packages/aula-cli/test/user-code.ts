// The capabilities of the user's code, as the CLI entry makes them (cli.ts): the module hooks of
// the CLI, registered on the first import of a test of this worker.
import { Capabilities } from "@beff/diy";
import { memoryStorage, type RunStorageCapability } from "aula-engine";

import type { LoadUserModuleCapability } from "../src/capabilities.ts";
import { importUserModule } from "../src/load-user.ts";

/** The store of the module hooks of this worker: they stay for its life. */
const hooks = Capabilities.create<RunStorageCapability>({ runStorage: memoryStorage() });

/** `loadUserModule`. */
export const userCode = (): Capabilities<LoadUserModuleCapability> =>
  Capabilities.create<LoadUserModuleCapability>({
    loadUserModule: (url) => importUserModule(hooks, url),
  });
