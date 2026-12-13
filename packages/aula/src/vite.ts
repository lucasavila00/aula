// `@beff/aula/vite`: the Vite plugin of the files that a video or a kit imports (#1127), for the
// Vitest of a kit: `plugins: [aulaFiles()]`. An import of a file that a scene loads
// (`import logo from "./logo.svg"`) is its `Asset`, by the rule of every module loader of aula
// (`assetModule`), so a test draws the file as `aula check` does. No async work at its import.
import { assetModule, isAssetFile } from "@beff/aula-core/asset";

/** A Vite plugin: the fields of Vite's `Plugin` that this plugin uses, so that `@beff/aula` does
 * not depend on Vite. */
export interface AulaFilesPlugin {
  readonly name: "aula-files";
  readonly enforce: "pre";
  load(id: string): string | null | undefined;
}

/** The Vite plugin that makes the import of each file that aula loads (`png`, `svg`, `mp4`, `ttf`,
 * …) its `Asset`: the module of the file, with the file at its absolute path. */
export function aulaFiles(): AulaFilesPlugin {
  return {
    name: "aula-files",
    enforce: "pre",
    load(id) {
      // A Vite id may carry a query (`?url`): the file is the path before it.
      const file = id.split("?")[0] ?? id;
      return isAssetFile(file) ? assetModule(file) : null;
    },
  };
}
