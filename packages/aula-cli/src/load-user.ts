// Loads a user TypeScript module for the CLI: registers the module hooks of the CLI
// (`aula-resolve-hook.ts`: bare `@beff/aula` to this CLI's public entry, and the imported files of a
// scene), then uses native `import()` so `AulaVideo`'s stack frames still name the chapter files.
// The project's installed `@beff/aula` is for types only.
import { registerHooks } from "node:module";

import type { Capabilities } from "@beff/diy";
import { type RunStorageCapability, once } from "aula-engine";

import { load, resolve } from "./aula-resolve-hook.ts";

/** The `loadUserModule` capability of an entry: its first import registers the hooks of this
 * thread, a lazy of `capabilities.runStorage`; the close of the scope takes them away. */
export function loadUserModule(capabilities: Capabilities<RunStorageCapability>): (url: string) => Promise<unknown> {
  const hooks = (): Disposable =>
    once(capabilities, "user-module-hooks", () => {
      const registered = registerHooks({ resolve, load });
      return { [Symbol.dispose]: () => registered.deregister() };
    });
  return (url) => {
    hooks();
    return import(url);
  };
}
