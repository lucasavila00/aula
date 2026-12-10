// Node module hooks, registered from `load-user.ts` before the project is imported. `resolve`
// maps bare `@beff/aula` to this CLI's public entry so user chapters share the CLI's engine.
// `load` gives an import with `?raw` (`import text from "./sample.ts?raw"`) the text of the file,
// as the bundler of `aula web` and `aula site` does.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { LoadHook, ResolveHook } from "node:module";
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

export const load: LoadHook = async (url, context, next) => {
  const file = new URL(url);
  if (file.protocol !== "file:" || file.search !== "?raw") return next(url, context);
  file.search = "";
  const text = await readFile(fileURLToPath(file), "utf8");
  return { shortCircuit: true, format: "module", source: `export default ${JSON.stringify(text)};\n` };
};
