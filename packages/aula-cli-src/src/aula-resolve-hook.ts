// Node module resolve hook: maps bare `@beff/aula` to this CLI's public entry so user chapters
// share the CLI's engine. Registered from `load-user.ts` before the project is imported.
import { existsSync } from "node:fs";
import type { ResolveHook } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function aulaPublicEntry(fromFile: string): string {
  const dir = dirname(fileURLToPath(fromFile));
  const bundled = join(dir, "aula.js");
  if (existsSync(bundled)) return bundled;
  return join(dir, "../../aula/src/index.ts");
}

const aula = aulaPublicEntry(import.meta.url);

export const resolve: ResolveHook = async (specifier, context, next) => {
  if (specifier === "@beff/aula") {
    return { shortCircuit: true, url: pathToFileURL(aula).href };
  }
  return next(specifier, context);
};
