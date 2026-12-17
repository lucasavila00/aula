// `@beff/aula/node`: for code that runs the authoring API in Node, such as the tests of a kit.
// - `nodeEngine()`: the engine and MathJax as capabilities, for `videoRun`: `await using run =
//   await videoRun(nodeEngine())`. One engine for each process or worker, made on its first use.
//   MathJax loads at the first formula.
// - `aulaFiles()`: the Vite plugin of the files that a video or a kit imports (#1127), for the
//   Vitest of a kit: `plugins: [aulaFiles()]`. An import of a file that a scene loads
//   (`import logo from "./logo.svg"`) is its `Asset`, by the rule of every module loader of aula
//   (`assetModule`), so a test draws the file as `aula check` does.
// No async work at its import.
import { readFile } from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import {
  assetModule,
  engineClient,
  initG2p,
  isAssetFile,
  Lazy,
  type EngineCapability,
  type TexCapability,
} from "aula-engine";
import { compileEngine } from "aula-engine/capability";
import { requireTex } from "aula-engine/node";

/** The engine and MathJax of this process or worker: they live as long as the process, so their
 * scope is never closed. */
const lazies = Lazy.scope();
const getEngine = lazies.async(async () => {
  const engine = await engineClient(await compileEngine((url) => readFile(url)));
  await initG2p(engine);
  return engine;
});
const tex = { sync: lazies.sync(requireTex) };

const engine = Capabilities.create<EngineCapability | TexCapability>({ getEngine, tex });

/** The engine of this process or worker as a capability, with the G2P data, and MathJax, which
 * loads at the first formula: each call gives the same engine. */
export function nodeEngine(): Capabilities<EngineCapability | TexCapability> {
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
