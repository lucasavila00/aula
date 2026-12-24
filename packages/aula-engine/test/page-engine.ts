// `aula-engine/test`: how the tests and the private tools of this repository load the browser code.
// `pageEngine()` is the bag of a worker of the page (packages/aula-player/src/pool/pool-worker-main.ts):
// the engine, the G2P of English and of Portuguese, and MathJax. The files of this package come from the disk, and the hosted
// files from aula's asset cache (`AULA_CACHE`, or `~/.cache/aula/assets`): a missing file is
// downloaded into it.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import type { BuildBuilt, MissingSpeech } from "../src/contract.ts";
import { catalogVoice } from "../src/index.ts";
import type { Assets, AssetsCapability } from "../src/files.ts";
import type { PinnedFile } from "../src/generated/interfaces/aula-engine-site.js";
import { getEngine, getEngineMemoized, textEngine } from "../src/load.ts";
import { memoryStorage, type RunStorageCapability } from "../src/run-storage.ts";
import { importTex, type TexCapability } from "../src/tex.ts";

/** The part of the WebAssembly API that the compile uses: the lib of this package has no WebAssembly
 * types. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

/** The `wasm` of `assets`, from the disk. */
export const diskFiles: Pick<Assets, "wasm"> = {
  wasm: async (url) => WebAssembly.compile(await readFile(new URL(url.href))),
};

/** The bytes of the hosted file `file`, from the asset cache. */
export async function hostedFile(file: PinnedFile): Promise<Uint8Array> {
  const [place] = (await getEngineMemoized(bag)).site.hostedFiles([file], null);
  if (place == null) throw new Error(`no place of ${file.name}`);
  const cached = path.join(process.env["AULA_CACHE"] ?? path.join(homedir(), ".cache/aula/assets"), place.path);
  if (!existsSync(cached)) {
    const answer = await fetch(place.url);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== file.sha256)
      throw new Error(`${place.url} does not have the pinned file (status ${answer.status})`);
    await mkdir(path.dirname(cached), { recursive: true });
    // Each test process writes its own file: the place has a complete file or none.
    const part = `${cached}.${process.pid}`;
    await writeFile(part, bytes);
    await rename(part, cached);
  }
  return readFile(cached);
}

/** The bag of a page. */
type PageBag = Capabilities<AssetsCapability | RunStorageCapability | TexCapability>;

const bag: PageBag = Capabilities.create<AssetsCapability | RunStorageCapability | TexCapability>({
  runStorage: memoryStorage(),
  assets: {
    ...diskFiles,
    hosted: async (file) => ({ _tag: "Right" as const, right: await hostedFile(file) }),
  },
  tex: importTex,
});

/** The bag of a page, with the G2P of each language in its engine: each call of a process or a Vitest worker
 * gives the same bag. */
export async function pageEngine(): Promise<PageBag> {
  await Promise.all((["en", "pt-br", "es"] as const).map((language) => textEngine(bag, language)));
  return bag;
}

/** The speech of each sentence of a built site by the voice `voice`, as a host asks `aula narrate` for it. */
export async function siteSpeech(voice: string, { cues, language }: BuildBuilt): Promise<MissingSpeech[]> {
  const { site, tts } = getEngine(await pageEngine());
  const { cache } = catalogVoice(site.catalog(), voice);
  const speech = cues
    .flatMap(({ sentences }) => sentences.map(({ plain, words }) => ({ plain, words: [...words] })))
    .map((sentence) => ({
      hash: tts.speechHash(voice, language, sentence),
      key: { cache, language, sentence, voice },
    }));
  return [...new Map(speech.map((one) => [one.hash, one])).values()];
}
