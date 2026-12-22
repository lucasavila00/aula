// `aula-engine/test`: how the tests and the private tools of this repository load the browser code.
// `pageEngine()` is the bag of a worker of the page (packages/aula-player/src/pool/pool-worker-main.ts):
// the engine, its G2P data and MathJax. Only the bytes of the files come from the disk.
import { readFile } from "node:fs/promises";

import { Capabilities } from "@beff/diy";

import type { Assets, AssetsCapability } from "../src/files.ts";
import { getG2pMemoized } from "../src/load.ts";
import { memoryStorage, type RunStorageCapability } from "../src/run-storage.ts";
import { importTex, type TexCapability } from "../src/tex.ts";

/** The part of the WebAssembly API that the compile uses: the lib of this package has no WebAssembly
 * types. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

/** The `packaged` and `wasm` of `assets`, from the disk. */
export const diskFiles: Pick<Assets, "packaged" | "wasm"> = {
  packaged: (url) => readFile(new URL(url.href)),
  wasm: async (url) => WebAssembly.compile(await readFile(new URL(url.href))),
};

/** The bag of a page. */
export type PageBag = Capabilities<AssetsCapability | RunStorageCapability | TexCapability>;

const bag: PageBag = Capabilities.create<AssetsCapability | RunStorageCapability | TexCapability>({
  runStorage: memoryStorage(),
  assets: {
    ...diskFiles,
    hosted: async (file) => ({ _tag: "Left" as const, left: `pageEngine() has no hosted file ${file.name}` }),
  },
  tex: importTex,
});

/** The bag of a page, with the G2P data in its engine: each call of a process or a Vitest worker gives
 * the same bag. */
export async function pageEngine(): Promise<PageBag> {
  await getG2pMemoized(bag);
  return bag;
}
