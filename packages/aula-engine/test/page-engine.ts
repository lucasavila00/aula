// `aula-engine/test`: how the tests and the private tools of this repository load the engine.
// `pageEngine()` is a bag with
// the engine, MathJax, and the highlighter of the aula program. The files of this package come from the disk, and the hosted
// files from aula's asset cache, through the aula program.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import type { BuildBuilt, MissingSpeech, PlayerVoice } from "../src/contract.ts";
import type { Assets, AssetsCapability, Highlight, HighlightCapability } from "../src/files.ts";
import { type Either, Problems } from "../src/errors.ts";
import type { NarrationLanguage, PinnedFile } from "../src/generated/site.ts";
import type { Cue, Script, VideoText } from "../src/generated/narration.ts";
import type { Diagnostic, Narration, Sentence } from "../src/index.ts";
import { getEngine, getEngineMemoized } from "../src/load.ts";
import { memoryStorage, type RunStorageCapability } from "../src/run-storage.ts";
import { catalogLanguage, catalogVoice } from "../src/voices.ts";
import { texClient } from "../src/tex-mathjax.ts";
import { type TexCapability, texClientOf } from "../src/tex.ts";

export {
  cueSentences,
  cueSpeech,
  type CueText,
  type NarratedChapter,
  narratedChapter,
  narratedChapters,
  type Speak,
} from "./speech.ts";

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
export function narrationScript(language: NarrationLanguage, text: VideoText): Script["cues"] {
  const answer: Either<Diagnostic, Script> = hostCall("voice.script", [{ language }, text]);
  if (answer._tag === "Left") throw new Problems([answer.left]);
  const { lexicon, texts } = answer.right;
  const problems = [...lexicon, ...texts.flat()];
  if (problems.length > 0) throw new Problems(problems);
  return answer.right.cues;
}

export type { Cue };

/** The speech of a cue in samples from its start: its length, and where each word and each sentence starts. `spoken` is
 * the number of words that the narrator speaks. A fake one has no sentences: then its speech has no margins. */
export interface Spoken {
  samples: number;
  words: readonly number[];
  sentences?: readonly number[] | null | undefined;
  spoken?: number | null | undefined;
}

/** The narration of each of `chapters` at `sampleRate`, as the program makes it: `spoken[i]` speaks `cues[i]`. */
export function narrations(
  chapters: readonly (readonly [cues: readonly Cue[], spoken: readonly Spoken[]])[],
  sampleRate: number,
): Narration[] {
  const answer: Either<Diagnostic, Narration[]> = hostCall("narrations", [chapters, sampleRate]);
  if (answer._tag === "Left") throw new Problems([answer.left]);
  return answer.right;
}

/** The narration of one chapter: that of `narrations`. */
export function chapterNarration(cues: readonly Cue[], spoken: readonly Spoken[], sampleRate: number): Narration {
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

/** A voice of a speech server (`ServerVoice` of crates/aula-contract). */
export type ServerVoice = PlayerVoice & { readonly version: string };

/** The speech of each sentence of a built site by the prebuilt voices of its video, as a host asks `aula narrate` for
 * it. `server` has the voices of the speech server. */
export async function siteSpeech(
  { cues, language, versions, videos }: BuildBuilt,
  server: readonly ServerVoice[],
): Promise<MissingSpeech[]> {
  const all = { ...versions, ...Object.fromEntries(server.map(({ id, version }) => [id, version])) };
  const voices = videos.map(({ id, prebuiltVoices }): [string, string[]] => [id, [...prebuiltVoices]]);
  const said = cues.map(({ video, sentences }): [string, Sentence[]] => [
    video,
    sentences.map(({ plain, words }) => ({ plain, words: [...words] })),
  ]);
  return getEngine(await pageEngine()).tts.siteSpeech(language, Object.entries(all), voices, said);
}
