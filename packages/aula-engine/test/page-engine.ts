// `aula-engine/test`: how the tests and the private tools of this repository load the engine.
// `pageEngine()` is a bag with
// the engine, MathJax, and the highlighter of the aula program. The files of this package come from the disk, and the hosted
// files from aula's asset cache, through the aula program.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import type { Assets, AssetsCapability, Highlight, HighlightCapability } from "../src/files.ts";
import { Problems } from "../src/errors.ts";
import type { Either } from "aula-contract/either";
import type { NarrationLanguage } from "aula-contract";
import type { ScriptCue, Script, VideoText } from "../src/generated/narration.ts";
import type { ClipSource, Diagnostic, Narration } from "../src/index.ts";
import { getEngineMemoized } from "../src/load.ts";
import { memoryStorage, type RunStorageCapability } from "../src/run-storage.ts";
import { texClient } from "../src/tex-mathjax.ts";
import { type TexCapability, texClientOf } from "../src/tex.ts";

import type { CueSpeech, Sentence, SentenceSpeech } from "./speech.ts";

export { ASSET_EXTENSIONS, fileAsset } from "./asset.ts";
export { estimateNarration } from "./estimate.ts";
export { readScene } from "./scene.ts";
export type { SceneLayer } from "../src/generated/component-types.ts";
export { KIND, LAYER } from "../src/generated/constants.ts";
export {
  type CueSpeech,
  cueSentences,
  cueSpeech,
  type CueText,
  silentSpeech,
  storedSpeech,
  type NarratedChapter,
  narratedChapter,
  narratedChapters,
  type Sentence,
  type SentenceSpeech,
  type Speak,
} from "./speech.ts";

/** The part of the WebAssembly API that the compile uses: the lib of this package has no WebAssembly
 * types. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

/** The `wasm` of `assets`, from the disk. */
export const diskFiles: Assets = {
  wasm: async (url) => WebAssembly.compile(await readFile(new URL(url.href))),
};

const { AULA_CACHE = "" } = process.env;
/** aula's asset cache, as `asset_cache` of the crate `aula-cdn` gives it: an empty variable is as one that is not there. */
export const ASSET_CACHE = AULA_CACHE === "" ? path.join(homedir(), ".cache/aula/assets") : AULA_CACHE;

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

/** What the files of an `embed` are: the program reads them. Each has its path on the disk. */
export const diskClips: ClipSource = {
  clip: (...args) => hostCall("clip", args),
  clipImage: (...args) => hostCall("clipImage", args),
};

/** A file of aula's host, as the program names it (`voice.files`). */
interface HostedFile {
  readonly key: string;
  readonly bytes: number;
  readonly sha256: string;
}

/** The paths of the hosted files, by their keys. */
const paths = new Map<string, string>();

/** The bytes of the hosted file `file`, from the asset cache: the program downloads a missing one into it. */
export async function hostedFile({ key }: Pick<HostedFile, "key">): Promise<Uint8Array> {
  let at = paths.get(key);
  if (at == null) {
    const answer: Either<Diagnostic, string> = hostCall("hosted", [{ key }]);
    if (answer._tag === "Left") throw new Problems([answer.left]);
    at = answer.right;
    paths.set(key, at);
  }
  return readFile(at);
}

/** The hosted files that the narrator of `language` needs: the weight file of its live voice, and the model of its G2P. */
export function voiceFiles(language: NarrationLanguage): { weights: HostedFile; model: HostedFile } {
  const [weights, model]: readonly [HostedFile, HostedFile] = hostCall("voice.files", [language]);
  return { weights, model };
}

/** The bytes of the weight file of the live voice of `language`. */
export const voiceWeights = (language: NarrationLanguage): Promise<Uint8Array> =>
  hostedFile(voiceFiles(language).weights);

/** Gets the files that the narrator of `language` needs into the asset cache. It gives the names of their folders there. */
export async function narratorFiles(language: NarrationLanguage): Promise<string[]> {
  const files = Object.values(voiceFiles(language));
  await Promise.all(files.map(hostedFile));
  return files.map(({ sha256 }) => sha256);
}

/** The highlighter of the program. */
const highlight: Highlight = (source) => hostCall("highlight", [source]);

/** The cues of the narration script of the written text `text` (`videoText`) in `language`, as the program makes them. A
 * problem of the text is an error. */
export function narrationScript(language: NarrationLanguage, text: VideoText): Script["cues"] {
  const answer: Either<Diagnostic, Script> = hostCall("voice.script", [{ language }, text]);
  if (answer._tag === "Left") throw new Problems([answer.left]);
  const { lexicon, texts } = answer.right;
  const problems = [...lexicon, ...texts.flat()];
  if (problems.length > 0) throw new Problems(problems);
  return answer.right.cues;
}

export type { ScriptCue };

/** The speech of a cue in samples from its start: its length, and where each word and each sentence starts. `spoken` is
 * the number of words that the narrator speaks. A fake one has no sentences: then its speech has no margins. */
export interface Spoken {
  samples: number;
  words: readonly number[];
  sentences?: readonly number[] | null | undefined;
  spoken?: number | null | undefined;
}

/** The name of the stored speech of `sentence` by the live voice of `language`. */
export const speechName = (language: NarrationLanguage, sentence: Sentence): string =>
  hostCall("speech.name", [language, sentence]);

/** The speech of a cue from that of each of its `sentences`, with `pause` seconds between them, as the program makes it. */
export function joinedSpeech(sentences: readonly SentenceSpeech[], pause: number): CueSpeech {
  const own = sentences.map(({ samples, words }) => ({ samples: [...samples], words: [...words] }));
  const { samples, words, sentences: starts } = hostCall("speech.join", [own, pause]);
  return { samples: Float32Array.from(samples), words, sentences: starts };
}

/** The narration of each of `chapters` at `sampleRate`, as the program makes it: `spoken[i]` speaks `cues[i]`. */
export function narrations(
  chapters: readonly (readonly [cues: readonly ScriptCue[], spoken: readonly Spoken[]])[],
  sampleRate: number,
): Narration[] {
  const answer: Either<Diagnostic, Narration[]> = hostCall("narrations", [chapters, sampleRate]);
  if (answer._tag === "Left") throw new Problems([answer.left]);
  return answer.right;
}

/** The narration of one chapter: that of `narrations`. */
export function chapterNarration(cues: readonly ScriptCue[], spoken: readonly Spoken[], sampleRate: number): Narration {
  const [made] = narrations([[cues, spoken]], sampleRate);
  if (made == null) throw new Error("the program gave no narration");
  return made;
}

/** What `pageEngine` gives. */
type PageCapability = AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability;

/** The bag of `pageEngine`. */
type PageBag = Capabilities<PageCapability>;

const bag: PageBag = Capabilities.create<PageCapability>({
  runStorage: memoryStorage(),
  assets: diskFiles,
  tex: (capabilities) => texClientOf(capabilities, texClient()),
  highlight,
});

/** The bag of a page, with its engine: each call of a process or a Vitest worker gives the same bag. */
export async function pageEngine(): Promise<PageBag> {
  await getEngineMemoized(bag);
  return bag;
}
