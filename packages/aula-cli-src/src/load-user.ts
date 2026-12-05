// Loads a user TypeScript module for the CLI: registers a resolve hook that maps bare
// `@beff/aula` and `@beff/aula/*` to this CLI's public entries, then uses native `import()` so
// `defineProject`'s stack frames still name the chapter files. The project's installed
// `@beff/aula` is for types only.
import { existsSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

let registered = false;

/** Registers the `@beff/aula` remap once for this process. */
function ensureAulaResolveHook(): void {
  if (registered) return;
  registered = true;
  const dir = dirname(fileURLToPath(import.meta.url));
  const bundled = join(dir, "aula-resolve-hook.js");
  const url = existsSync(bundled) ? pathToFileURL(bundled).href : pathToFileURL(join(dir, "aula-resolve-hook.ts")).href;
  register(url);
}

/** A `load` for `loadProject`: remaps `@beff/aula` to the CLI, then imports `url`. */
export function loadUserModule(): (url: string) => Promise<unknown> {
  ensureAulaResolveHook();
  return (url) => import(url);
}
