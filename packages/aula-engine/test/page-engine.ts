// `aula-engine/test`: how the tests and the private tools of this repository load the engine.
// `pageEngine()` is a bag with
// the engine, MathJax, and the highlighter of the aula program. The files of this package come from the disk, and the hosted
// files from aula's asset cache, through the aula program.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import type { BuildBuilt, MissingSpeech } from "../src/contract.ts";
import type { Assets, AssetsCapability, Highlight, HighlightCapability } from "../src/files.ts";
import { type Either, Problems } from "../src/errors.ts";
import type { NarrationLanguage, PinnedFile } from "../src/generated/site.ts";
import type { Script, VideoText } from "../src/generated/narration.ts";
import type { Diagnostic, ScriptCue, Sentence } from "../src/index.ts";
import { getEngine, getEngineMemoized } from "../src/load.ts";
import { memoryStorage, type RunStorageCapability } from "../src/run-storage.ts";
import { engineCues } from "../src/text.ts";
import { catalogLanguage, catalogVoice } from "../src/voices.ts";
import { texClient } from "../src/tex-mathjax.ts";
import { type TexCapability, texClientOf } from "../src/tex.ts";

export { cueSentences, cueSpeech, type CueText, type NarratedChapter, narratedChapter, type Speak } from "./speech.ts";

/** The part of the WebAssembly API that the compile uses: the lib of this package has no WebAssembly
 * types. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

/** The `wasm` of `assets`, from the disk. */
export const diskFiles: Pick<Assets, "wasm"> = {
  wasm: async (url) => WebAssembly.compile(await readFile(new URL(url.href))),
};

/** aula's asset cache. */
export const ASSET_CACHE = process.env["AULA_CACHE"] ?? path.join(homedir(), ".cache/aula/assets");

/** The program of this checkout, which `pnpm build:aula` makes. */
const PROGRAM = path.join(import.meta.dirname, "../../../target/aula");

/** The answer of the function `name` of the host of the program for `args`, from `aula --host <name>`. */
function hostCall(name: string, args: readonly unknown[]) {
  const { status, stdout, stderr, error } = spawnSync(PROGRAM, ["--host", name], {
    input: JSON.stringify(args),
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (status !== 0)
    throw new Error(`${PROGRAM} --host ${name} failed (pnpm build:aula makes it): ${stderr}`, { cause: error });
  return JSON.parse(stdout);
}

/** The paths of the hosted files, by their SHA-256. */
const paths = new Map<string, string>();

/** The bytes of the hosted file `file`, from the asset cache: the program downloads a missing one into it. */
export async function hostedFile({ sha256 }: PinnedFile): Promise<Uint8Array> {
  let at = paths.get(sha256);
  if (at == null) {
    const answer: Either<Diagnostic, string> = hostCall("hosted", [{ sha256 }]);
    if (answer._tag === "Left") throw new Problems([answer.left]);
    at = answer.right;
    paths.set(sha256, at);
  }
  return readFile(at);
}

/** The weight file of the live voice of `language`. */
async function weightFile(language: NarrationLanguage): Promise<PinnedFile> {
  const { catalog } = await getEngineMemoized(bag);
  const [weights] = catalogVoice(catalog, catalogLanguage(catalog, language).defaultVoice).files;
  if (weights == null) throw new Error(`the live voice of ${language} has no weight file`);
  return weights;
}

/** The bytes of the weight file of the live voice of `language`. */
export const voiceWeights = async (language: NarrationLanguage): Promise<Uint8Array> =>
  hostedFile(await weightFile(language));

/** Gets the files that the narrator of `language` needs into the asset cache: the weight file and the model of its G2P.
 * It gives the names of their folders there. */
export async function narratorFiles(language: NarrationLanguage): Promise<string[]> {
  const { catalog } = await getEngineMemoized(bag);
  // The other files of a text model are its licenses.
  const [model] = catalog.textModels.find((one) => one.language === language)?.files ?? [];
  if (model == null) throw new Error(`no text model of ${language}`);
  const files = [await weightFile(language), model];
  await Promise.all(files.map(hostedFile));
  return files.map(({ sha256 }) => sha256);
}

/** The highlighter of the program. */
export const highlight: Highlight = (source) => hostCall("highlight", [source]);

/** The cues of the narration script of the written text `text` (`videoText`) in `language`, as the program makes them. A
 * problem of the text is an error. */
export function narrationScript(language: NarrationLanguage, text: VideoText): ScriptCue[][] {
  const answer: Either<Diagnostic, Script> = hostCall("voice.script", [{ language }, text]);
  if (answer._tag === "Left") throw new Problems([answer.left]);
  const { lexicon, texts } = answer.right;
  const problems = [...lexicon, ...texts.flat()];
  if (problems.length > 0) throw new Problems(problems);
  return answer.right.cues.map(engineCues);
}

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

/** The bag of a page, with its engine: each call of a process or a Vitest worker gives the same bag. */
export async function pageEngine(): Promise<PageBag> {
  await getEngineMemoized(bag);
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
