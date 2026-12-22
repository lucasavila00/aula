// The modules of a repository in Node (`repositoryModules`): the files of its bundle go to the temporary
// folder of the system, and Node imports them. They import the `@beff/aula` and `@beff/aula-method`
// that this process runs.

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { RepositoryModules } from "./capabilities.ts";

/** The URL of the module of each package that aula provides: the entries of the npm package (the
 * published CLI has no `@beff/aula` dependency), or the workspace packages in a checkout. */
function provided(): RepositoryModules["provided"] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const built = existsSync(path.join(here, "aula.js"));
  const aula = built ? pathToFileURL(path.join(here, "aula.js")).href : import.meta.resolve("@beff/aula");
  const method = built
    ? pathToFileURL(path.join(here, "aula-method.js")).href
    : new URL("../../aula-method/src/index.ts", import.meta.url).href;
  return { "@beff/aula": aula, "@beff/aula-method": method };
}

/** The modules of a repository in Node. */
export const nodeModules: RepositoryModules = {
  esbuild: () => import("esbuild-wasm"),
  folder: os.tmpdir(),
  provided: provided(),
  load: (url) => import(url),
};
