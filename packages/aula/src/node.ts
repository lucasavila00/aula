// `@beff/aula/node`: for code that runs the authoring API in Node, such as the tests of a kit.
// - `nodeEngine()`: the engine, its G2P data and MathJax as capabilities, for `videoRun`: `await
//   using run = await videoRun(nodeEngine())`. One engine for each process or worker, made on its
//   first use. The G2P data loads with the engine, and MathJax at the first formula.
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
  fault,
  isAssetFile,
  Lazy,
  textData,
  type EngineCapability,
  type G2pCapability,
  type LaziesCapability,
  type TaggerCapability,
  type TexCapability,
  type TextFilesCapability,
} from "aula-engine";
import { compileEngine, readG2pFile } from "aula-engine/capability";
import { requireTex } from "aula-engine/node";

/** The engine, its text data and MathJax of this process or worker: they live as long as the
 * process, so their scope is never closed. */
const lazies = Lazy.scope();
const loaded = Capabilities.create<EngineCapability | LaziesCapability | TextFilesCapability>({
  lazies,
  getEngine: lazies.async(async () => engineClient(await compileEngine((url) => readFile(url)))),
  textFiles: {
    g2pFile: (name) => readG2pFile((url) => readFile(url), name),
    taggerFiles: (language) =>
      fault(`nodeEngine() has no tagger of ${language}`, "the aula command reads the taggers of pt-BR and es"),
  },
});
const text = textData(loaded);
// The code of a video reads words: the engine of a run has the G2P data.
const engine = Capabilities.create<
  EngineCapability | G2pCapability | LaziesCapability | TaggerCapability | TexCapability
>({
  ...text,
  lazies,
  getEngine: text.getG2p,
  tex: { sync: lazies.sync(requireTex) },
});

/** The engine of this process or worker as a capability, with the G2P data, and MathJax, which
 * loads at the first formula, and the scope that holds them: each call gives the same engine. */
export function nodeEngine(): Capabilities<
  EngineCapability | G2pCapability | LaziesCapability | TaggerCapability | TexCapability
> {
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
