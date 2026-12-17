// Loads a user TypeScript module for the CLI: registers the module hooks of the CLI
// (`aula-resolve-hook.ts`: bare `@beff/aula` to this CLI's public entry, and the imported files of a
// scene), then uses native `import()` so `AulaVideo`'s stack frames still name the chapter files.
// The project's installed `@beff/aula` is for types only.
import { registerHooks } from "node:module";

import type { LazyScope } from "aula-engine";

import { load, resolve } from "./aula-resolve-hook.ts";

/** The `loadUserModule` capability of an entry: its first import registers the hooks of this
 * thread, a lazy of `lazies`; the close of `lazies` takes them away. */
export function loadUserModule(lazies: LazyScope): (url: string) => Promise<unknown> {
  const hooks = lazies.sync(() => {
    const registered = registerHooks({ resolve, load });
    return { [Symbol.dispose]: () => registered.deregister() };
  });
  return (url) => {
    hooks();
    return import(url);
  };
}
