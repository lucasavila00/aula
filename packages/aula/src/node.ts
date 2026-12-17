// `@beff/aula/node`: for code that runs the authoring API in Node, such as the tests of a kit.
// - `nodeEngine()`: the engine as a capability, for `videoRun`: `await using run = await
//   videoRun(nodeEngine())`. One engine for each process or worker, made on its first use.
// - `aulaFiles()`: the Vite plugin of the files that a video or a kit imports (#1127), for the
//   Vitest of a kit: `plugins: [aulaFiles()]`. An import of a file that a scene loads
//   (`import logo from "./logo.svg"`) is its `Asset`, by the rule of every module loader of aula
//   (`assetModule`), so a test draws the file as `aula check` does.
// No async work at its import.
import { readFile } from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import { assetModule, engineClient, initG2p, isAssetFile, Lazy, type EngineCapability } from "aula-engine";
import { compileEngine } from "aula-engine/capability";
import { lazyTex } from "aula-engine/node";

/** The engine of this process or worker: it lives as long as the process, so its scope is never
 * closed. */
const lazies = Lazy.scope();
const getEngine = lazies.async(async () => {
  // MathJax loads at the first formula.
  lazyTex();
  const engine = await engineClient(await compileEngine((url) => readFile(url)));
  await initG2p(engine);
  return engine;
});

const engine = Capabilities.create<EngineCapability>({ getEngine });

/** The engine of this process or worker as a capability, with the G2P data: each call gives the
 * same engine. */
export function nodeEngine(): Capabilities<EngineCapability> {
  return engine;
}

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
