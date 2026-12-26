// `aula-engine/test`: how the tests and the private tools of this repository load the engine.
// `pageEngine()` is a bag with
// the engine, the G2P of English and of Portuguese, MathJax, and the highlighter of the aula program. The files of this package come from the disk, and the hosted
// files from aula's asset cache (`AULA_CACHE`, or `~/.cache/aula/assets`): a missing file is
// downloaded into it.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import type { BuildBuilt, MissingSpeech } from "../src/contract.ts";
import type { Assets, AssetsCapability, Highlight, HighlightCapability } from "../src/files.ts";
import type { PinnedFile } from "../src/generated/site.ts";
import type { Sentence } from "../src/index.ts";
import { getEngine, getEngineMemoized, textEngine } from "../src/load.ts";
import { memoryStorage, type RunStorageCapability } from "../src/run-storage.ts";
import { texClient } from "../src/tex-mathjax.ts";
import { type TexCapability, texClientOf } from "../src/tex.ts";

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

/** The program of this checkout, which `pnpm build:aula` makes. */
const PROGRAM = path.join(import.meta.dirname, "../../../target/aula");

/** The highlighter, from `aula --highlight`. */
export const highlight: Highlight = (source) => {
  const { status, stdout, stderr, error } = spawnSync(PROGRAM, ["--highlight"], {
    input: JSON.stringify(source),
    encoding: "utf8",
  });
  if (status !== 0)
    throw new Error(`${PROGRAM} --highlight failed (pnpm build:aula makes it): ${stderr}`, { cause: error });
  return JSON.parse(stdout);
};

/** What `pageEngine` gives. */
type PageCapability = AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability;

/** The bag of `pageEngine`. */
type PageBag = Capabilities<PageCapability>;

const bag: PageBag = Capabilities.create<PageCapability>({
  runStorage: memoryStorage(),
  assets: {
    ...diskFiles,
    hosted: async (file) => ({ _tag: "Right" as const, right: await hostedFile(file) }),
  },
  tex: (capabilities) => texClientOf(capabilities, texClient()),
  highlight,
});

/** The bag of a page, with the G2P of each language in its engine: each call of a process or a Vitest worker
 * gives the same bag. */
export async function pageEngine(): Promise<PageBag> {
  await Promise.all((["en", "pt-BR", "es"] as const).map((language) => textEngine(bag, language)));
  return bag;
}

/** The speech of each sentence of a built site by the prebuilt voices of its video, as a host asks `aula narrate` for
 * it. */
export async function siteSpeech({ cues, language, videos }: BuildBuilt): Promise<MissingSpeech[]> {
  const voices = videos.map(({ id, prebuiltVoices }): [string, string[]] => [id, [...prebuiltVoices]]);
  const said = cues.map(({ video, sentences }): [string, Sentence[]] => [
    video,
    sentences.map(({ plain, words }) => ({ plain, words: [...words] })),
  ]);
  return getEngine(await pageEngine()).tts.siteSpeech(language, voices, said);
}
