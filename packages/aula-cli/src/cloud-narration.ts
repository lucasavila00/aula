// The narration step of docs/contracts/build-play.md: the text of each sentence of a site, and the speech of its
// prebuilt voices. `aula narrate` makes the speech for a host, and `aula build --prebuilt` makes it for its own
// mix step (mix.ts): the two differ only in who speaks and in where the speech is stored (ADR 63).
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import type { BuildCue, BuildVideo, MissingSpeech, SpeechKey } from "aula-engine/contract";
import { Parsers } from "aula-engine/parsers";
import {
  type AssetsCapability,
  catalogVoice,
  fault,
  getCatalogMemoized,
  getEngineMemoized,
  parseJson,
  Problems,
  wrongArgument,
  type RunStorageCapability,
  type NarrationLanguage,
  type Sentence,
  type SentenceSpeech,
} from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { cueSentences, type NarratorCapability, projectScript, warpedSpeech } from "aula-voice";
import type { LocalVideo } from "aula-project";
import type { FsCapability } from "aula-project/program";

import type { NativeVoiceCapability, StoppingCapability } from "./capabilities.ts";
import { tempFolder } from "./temp.ts";

/** The sentences that the speech server of a host speaks at the same time for a build. */
const AT_ONCE = 8;

/** What the narration uses. */
type NarrateCapabilities = Capabilities<
  | AssetsCapability
  | FsCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | NativeVoiceCapability
  | RunStorageCapability
  | StoppingCapability
>;

export interface Listed {
  /** The language of the repository. */
  language: NarrationLanguage;
  /** The cache number of each voice that needs audio. */
  cacheNumbers: Record<string, number>;
  cues: BuildCue[];
  /** The link id and the voices of each video, by its id. */
  picks: Map<string, Pick<BuildVideo, "linkId" | "narrator" | "prebuiltVoices">>;
}

/** The answer of the narration service to `what`, or the error of a failed request. */
async function answer(
  capabilities: Capabilities<HttpCapability>,
  what: string,
  url: string,
  init: Parameters<NarrateCapabilities["http"]>[1],
): Promise<Response> {
  const response = await capabilities.http(url, init);
  if (response.ok) return response;
  const body = (await response.text()).trim();
  return fault(
    `${what} failed: HTTP ${String(response.status)}${body === "" ? "" : `: ${body}`}`,
    "fix the cause, and push again",
  );
}

/** The sentences of the videos `projects` of a repository in `language`, and the voices of each video. */
export async function listCues(
  capabilities: Capabilities<AssetsCapability | NarratorCapability | RunStorageCapability>,
  language: NarrationLanguage,
  projects: readonly LocalVideo[],
): Promise<Listed> {
  const catalog = await getCatalogMemoized(capabilities);
  const cacheNumbers: Listed["cacheNumbers"] = {};
  const cues: Listed["cues"] = [];
  const picks: Listed["picks"] = new Map();
  for (const project of projects) {
    const { id, linkId, narrator, prebuiltVoices } = project;
    picks.set(id, { linkId, narrator, prebuiltVoices: [...prebuiltVoices] });
    for (const voice of prebuiltVoices) cacheNumbers[voice] = catalogVoice(catalog, voice).cache;
    const read = project.text();
    if (read._tag === "Left") throw new Problems(read.left);
    const script = await projectScript(capabilities, language, read.right);
    for (const [chapterNumber, spoken] of script.entries()) {
      for (const cue of spoken) cues.push({ video: id, chapterNumber, sentences: cueSentences(capabilities, cue) });
    }
  }
  return { language, cacheNumbers, picks, cues };
}

/** `sentence` with the lists of the engine's type. */
const mutable = ({ words, plain }: SpeechKey["sentence"]): Sentence => ({ words: [...words], plain });

/** Calls `make`, which speaks a sentence and stores its speech, for each of `missing`: `atOnce` at the same time. When
 * `stopping` is true, it starts no other sentence, and those that it started end. It gives how many it made. */
async function speakEach(
  capabilities: Capabilities<LogCapability>,
  missing: readonly MissingSpeech[],
  atOnce: number,
  stopping: () => boolean,
  make: (one: MissingSpeech) => Promise<unknown>,
): Promise<number> {
  let next = 0;
  let done = 0;
  // A server gets a line only after some seconds with no other one: a site has hundreds of sentences.
  const say = capabilities.log.working ?? capabilities.log.progress;
  const work = async (): Promise<void> => {
    for (let at = next++; at < missing.length && !stopping(); at = next++) {
      await make(missing[at] ?? fault("no sentence"));
      done += 1;
      say?.(`narrated ${String(done)}/${String(missing.length)} sentences`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, missing.length) }, work));
  return done;
}

/** Makes the speech that the site of `listed` needs, each sentence one time: `aula build --prebuilt` has only the
 * live voice. The narrator of the CLI keeps it in the `aula-speech/` folder of the asset cache, and speaks only a
 * sentence that is not there. */
export async function narrateSite(
  capabilities: Capabilities<
    AssetsCapability | LogCapability | NarratorCapability | NativeVoiceCapability | RunStorageCapability
  >,
  { language, picks, cues }: Listed,
): Promise<void> {
  const { tts } = await getEngineMemoized(capabilities);
  const voices = [...picks].map(([video, { prebuiltVoices }]): [string, string[]] => [video, [...prebuiltVoices]]);
  const said = cues.map(({ video, sentences }): [string, Sentence[]] => [video, sentences.map(mutable)]);
  await speakEach(
    capabilities,
    tts.siteSpeech(language, voices, said),
    capabilities.nativeVoice.atOnce,
    () => false,
    ({ key }) => capabilities.narrator.of(language).speak(mutable(key.sentence)),
  );
}

export async function narrate(
  capabilities: NarrateCapabilities,
  file: string,
  folder: string,
  url: string | number | null | undefined,
): Promise<void> {
  if (typeof url !== "string") throw wrongArgument("narrate needs --narrator-url", "run `aula narrate --help`");
  const service = url.replace(/\/$/, "");
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.MissingSpeech.safeParse(json.right);
  if (!parsed.success)
    return fault(
      "invalid list of missing speech",
      "give a list of `MissingSpeech`: docs/contracts/build-play.md has its form",
    );
  const missing = parsed.data;
  const { site, tts } = await getEngineMemoized(capabilities);
  const hashes = new Set<string>();
  for (const { hash, key } of missing) {
    if (tts.speechHash(key.voice, key.language, mutable(key.sentence)) !== hash)
      return fault(`wrong speech hash ${hash}`, "use the version of aula that made the site");
    if (hashes.has(hash)) return fault(`duplicate speech ${hash}`);
    hashes.add(hash);
  }
  /** The speech of one sentence, from the host. */
  const sound =
    (voice: string) =>
    async (text: string): Promise<Float32Array> => {
      const spoken = await answer(
        capabilities,
        `the speech of "${text}"`,
        `${service}/speech?voice=${encodeURIComponent(voice)}`,
        {
          method: "POST",
          headers: { "Content-Type": "text/plain; charset=utf-8" },
          body: text,
        },
      );
      return tts.speechWav(new Uint8Array(await spoken.arrayBuffer()));
    };
  /** True when the engine speaks for `key`: its voice is the live voice of the language. */
  const live = ({ voice, language }: SpeechKey): boolean => voice === site.defaultVoice(language);
  /** The speech of `key`. The speech server gives a sound with no word times: they come from the speech of the live
   * voice. */
  const speak = (key: SpeechKey): Promise<SentenceSpeech> => {
    const narrator = capabilities.narrator.of(key.language);
    const sentence = mutable(key.sentence);
    return live(key) ? narrator.speak(sentence) : warpedSpeech(capabilities, sentence, sound(key.voice), narrator);
  };
  const byEngine = missing.every(({ key }) => live(key));
  // The host keeps the speech while this command runs: a file with the name of a hash is complete.
  const made = await speakEach(
    capabilities,
    missing,
    byEngine ? capabilities.nativeVoice.atOnce : AT_ONCE,
    () => capabilities.stopping(),
    async ({ hash, key }) => {
      const speech = tts.speechBytes(await speak(key));
      await using work = await tempFolder(capabilities, path.join(folder, `.${hash}.`));
      const staged = path.join(work.path, hash);
      await capabilities.fs.writeFile(staged, speech);
      await capabilities.fs.rename(staged, path.join(folder, hash));
    },
  );
  const of = made < missing.length ? ` of ${String(missing.length)}: the host stopped the command` : "";
  capabilities.log.out(`aula narrate: ${String(made)} ${made === 1 ? "sentence" : "sentences"}${of}`);
}
