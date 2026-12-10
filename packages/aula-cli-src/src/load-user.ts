// Loads a user TypeScript module for the CLI: registers the module hooks of the CLI
// (`aula-resolve-hook.ts`: bare `@beff/aula` to this CLI's public entry, and the imported files of a
// scene), then uses native `import()` so `AulaVideo`'s stack frames still name the chapter files.
// The project's installed `@beff/aula` is for types only.
import { registerHooks } from "node:module";

import { load, resolve } from "./aula-resolve-hook.ts";

let registered = false;

/** Registers the hooks once for this thread. */
function ensureAulaHooks(): void {
  if (registered) return;
  registered = true;
  registerHooks({ resolve, load });
}

/** A `load` for `loadVideo`: registers the hooks, then imports `url`. */
export function loadUserModule(): (url: string) => Promise<unknown> {
  ensureAulaHooks();
  return (url) => import(url);
}
