// Loads a user TypeScript module for the CLI: registers the module hooks of the CLI
// (`aula-resolve-hook.ts`: bare `@beff/aula` to this CLI's public entry, and the imported files of a
// scene), then uses native `import()` so `AulaVideo`'s stack frames still name the chapter files.
// The project's installed `@beff/aula` is for types only.
import { registerHooks } from "node:module";

import type { Capabilities } from "@beff/diy";
import { type RunStorageCapability, once } from "aula-engine";

import { load, resolve } from "./aula-resolve-hook.ts";

/** Imports the user's module at `url` (the `loadUserModule` capability of an entry): the first
 * import registers the hooks of this thread, kept in `capabilities.runStorage`; its close takes them
 * away. */
export function importUserModule(capabilities: Capabilities<RunStorageCapability>, url: string): Promise<unknown> {
  getUserModuleHooksMemoized(capabilities);
  return import(url);
}

/** The module hooks of this thread, registered on the first call. */
function getUserModuleHooksMemoized(capabilities: Capabilities<RunStorageCapability>): Disposable {
  return once(capabilities, "user-module-hooks", () => {
    const registered = registerHooks({ resolve, load });
    return { [Symbol.dispose]: () => registered.deregister() };
  });
}
