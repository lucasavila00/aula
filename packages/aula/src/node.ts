// `@beff/aula/node`: for code that runs the authoring API in Node, such as the tests of a kit.
// - `nodeEngine()`: the root bag of a test, for `videoRun`: `await using run = await
//   videoRun(await nodeEngine())`. The files of aula's packages, MathJax, which loads at the first
//   formula, and one lazy scope for each process or worker. The code of a video reads words: the
//   engine of the bag has the G2P data.
// - `aulaFiles()`: the Vite plugin of the files that a video or a kit imports (#1127), for the
//   Vitest of a kit: `plugins: [aulaFiles()]`. An import of a file that a scene loads
//   (`import logo from "./logo.svg"`) is its `Asset`, by the rule of every module loader of aula
//   (`assetModule`), so a test draws the file as `aula check` does.
// No async work at its import.
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import {
  assetModule,
  type AssetsCapability,
  type EngineFsCapability,
  getG2pMemoized,
  isAssetFile,
  type RunStorageCapability,
  type TexCapability,
  memoryStorage,
} from "aula-engine";
import { packagedFiles, requireTex } from "aula-engine/node";
import { videoRun } from "./run-engine.ts";

/** The engine, its text data and MathJax of this process or worker live as long as the process,
 * so the store is never closed. */
const runStorage = memoryStorage();
const bag = Capabilities.create<AssetsCapability | RunStorageCapability | TexCapability | EngineFsCapability>({
  runStorage,
  assets: {
    ...packagedFiles((url) => readFile(url)),
    hosted: async (file) => ({ _tag: "Left" as const, left: `nodeEngine() has no hosted file ${file.name}` }),
  },
  fs: { readFileSync, writeFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, readdirSync, lstatSync },
  tex: { sync: requireTex },
});

let loaded: Promise<void> | undefined | null;

/** Opens a temporary run of `bag` to load its G2P data, then closes it. */
async function loadNodeEngine(): Promise<void> {
  await using _run = await videoRun(bag);
  await getG2pMemoized(bag);
}

/** The root bag of a test, with the G2P data in its engine: each call gives the same bag. It opens
 * a temporary run to load the G2P data, then closes it; the engine stays in the bag's run storage. */
export async function nodeEngine(): Promise<
  Capabilities<AssetsCapability | RunStorageCapability | TexCapability | EngineFsCapability>
> {
  loaded ??= loadNodeEngine();
  await loaded;
  return bag;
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
