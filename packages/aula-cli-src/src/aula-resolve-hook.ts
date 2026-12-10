// The module hooks of the CLI in Node (`aula check`, `preview`, `export`), registered from
// `load-user.ts` before the project is imported, in the thread that imports it:
// - bare `@beff/aula` is this CLI's public entry, so user chapters share the CLI's engine;
// - an import of a file that a scene loads (`import logo from "./logo.svg"`) is its asset module
//   (`assetModule` of @beff/aula-core, the rule of every module loader of aula);
// - an import of a file that is not there, or of a file that is neither a module nor an asset, is
//   an error at the line of the import, with its fix (`missingFile`, `unknownFile`).
// Node's `next` reports a missing file or an unknown extension only by a throw: the hooks catch it
// at the call, and throw it again unless it is one of those two.
import { existsSync, readFileSync } from "node:fs";
import type { LoadHookSync, ResolveHookSync } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { assetModule, importError, isAssetFile, missingFile, unknownFile } from "@beff/aula-core/asset";
import { framePath } from "@beff/aula-core/run";

function aulaPublicEntry(fromFile: string): string {
  const dir = dirname(fileURLToPath(fromFile));
  const bundled = join(dir, "aula.js");
  if (existsSync(bundled)) return bundled;
  return join(dir, "../../aula/src/index.ts");
}

const aula = aulaPublicEntry(import.meta.url);

/** The import that first resolved each URL: its specifier and its module (a `file:` URL), for an
 * error of the load of the URL. */
const importers = new Map<string, { specifier: string; parent: string }>();

/** The text of the module at the `file:` URL `url`: a module that imports, so it is there. */
const textOf = (url: string): string => readFileSync(new URL(url), "utf8");

const codeOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null ? Reflect.get(error, "code") : undefined;

const relative = (specifier: string): boolean => specifier.startsWith("./") || specifier.startsWith("../");

export const resolve: ResolveHookSync = (specifier, context, next) => {
  if (specifier === "@beff/aula") return { shortCircuit: true, url: pathToFileURL(aula).href };
  const parent = context.parentURL;
  try {
    const resolved = next(specifier, context);
    if (parent?.startsWith("file:") === true && !importers.has(resolved.url)) {
      importers.set(resolved.url, { specifier, parent });
    }
    return resolved;
  } catch (error) {
    if (codeOf(error) !== "ERR_MODULE_NOT_FOUND" || !relative(specifier) || parent?.startsWith("file:") !== true) {
      throw error;
    }
    const looked = framePath(new URL(specifier, parent).href);
    throw importError(missingFile(specifier, looked), framePath(parent), textOf(parent), specifier);
  }
};

export const load: LoadHookSync = (url, context, next) => {
  if (url.startsWith("file:") && isAssetFile(new URL(url).pathname)) {
    return { shortCircuit: true, format: "module", source: assetModule(framePath(url)) };
  }
  try {
    return next(url, context);
  } catch (error) {
    const from = importers.get(url);
    if (codeOf(error) !== "ERR_UNKNOWN_FILE_EXTENSION" || from === undefined) throw error;
    throw importError(unknownFile(from.specifier), framePath(from.parent), textOf(from.parent), from.specifier);
  }
};
