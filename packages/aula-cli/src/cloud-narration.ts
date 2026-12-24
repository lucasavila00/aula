// The narration step of docs/contracts/build-play.md: the text of each sentence of a site, and the speech of its
// prebuilt voices. `aula narrate` makes the speech for a host, and `aula build --prebuilt` makes it for its own
// site: the two differ only in who speaks and in where the speech is stored (ADR 63).
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import type { BuildCue, MissingSpeech, PrebuiltVideo, SpeechKey } from "aula-engine/contract";
import { Parsers } from "aula-engine/parsers";
import { resolveChapters } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  catalogVoice,
  fault,
  getCatalogMemoized,
  getEngineMemoized,
  narrationScript,
  parseJson,
  Problems,
  wrongArgument,
  type RunStorageCapability,
  type NarrationLanguage,
  type Sentence,
  type SentenceSpeech,
  type SpeechClock,
  type TimesFile,
} from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { cueSentences, cueTime, type NarratorCapability, warpedSpeech } from "aula-voice";
import type { EsbuildCapability } from "aula-project";
import type { SiteCapability } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";
import { texts } from "aula-video";

import type { RepositoryModulesCapability } from "./capabilities.ts";
import { withRepository } from "./repository-load.ts";

/** The sentences that a build makes at the same time. */
const AT_ONCE = 8;

/** What the narration uses. */
type NarrateCapabilities = Capabilities<
  AssetsCapability | FsCapability | HttpCapability | LogCapability | NarratorCapability | RunStorageCapability
>;

export interface Listed {
  /** The language of the repository. */
  language: NarrationLanguage;
  /** The cache number of each voice that needs audio. */
  cacheNumbers: Record<string, number>;
  cues: BuildCue[];
  /** The voices of each video, by its id. */
  picks: Map<string, Pick<PrebuiltVideo, "narrator" | "prebuiltVoices">>;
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

export async function listCues(
  capabilities: Capabilities<
    | AssetsCapability
    | EsbuildCapability
    | FsCapability
    | NarratorCapability
    | RepositoryModulesCapability
    | RunStorageCapability
    | SiteCapability
  >,
  cwd: string,
  folder: string,
): Promise<Listed> {
  const found = await withRepository(
    capabilities,
    cwd,
    folder,
    { rules: false, folderLabel: path.relative(cwd, folder) || ".", command: "build" },
    async (built): Promise<Either<Diagnostic[], Listed>> => {
      const { site, tts } = await getEngineMemoized(capabilities);
      const catalog = await getCatalogMemoized(capabilities);
      const cacheNumbers: Listed["cacheNumbers"] = {};
      let language: NarrationLanguage | null | undefined = null;
      const cues: Listed["cues"] = [];
      const picks: Listed["picks"] = new Map();
      for (const video of built.loaded.videos) {
        const project = await resolveChapters(video, null);
        const { narrator, prebuiltVoices } = project.theme.narration;
        const voices = prebuiltVoices ?? [narrator];
        picks.set(project.id, { narrator, prebuiltVoices: voices });
        for (const voice of voices) cacheNumbers[voice] = catalogVoice(catalog, voice).cache;
        language = project.language;
        // The clock of the times of the snapshot. The check kept the time of each cue.
        const reference = capabilities.narrator.of(site.defaultVoice(project.language), project.language);
        const script = narrationScript(capabilities, project, texts(project, built.host));
        for (const [chapter, spoken] of script.entries()) {
          for (const cue of spoken) {
            const time = await cueTime(capabilities, cue, (sentence) => reference.predict(sentence));
            if (time == null) return fault("the check passed a cue with no speech", "report it");
            cues.push({
              video: project.id,
              chapterNumber: chapter,
              seconds: time.samples / time.sampleRate,
              gap: tts.sentenceGap(cue.sentencePause),
              sentences: cueSentences(capabilities, cue),
            });
          }
        }
      }
      if (language == null) return fault("the repository has no video", "add a video");
      return { _tag: "Right", right: { language, cacheNumbers, picks, cues } };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** `sentence` with the lists of the engine's type. */
const mutable = ({ words, plain }: SpeechKey["sentence"]): Sentence => ({ words: [...words], plain });

/** The speech of `key` by the engine. The narrator of the CLI keeps it in the `aula-speech/` folder of the
 * asset cache, and speaks only a sentence that is not there. */
export const engineSpeech = (
  capabilities: Capabilities<NarratorCapability>,
  { voice, language, sentence }: SpeechKey,
): Promise<SentenceSpeech> => capabilities.narrator.of(voice, language).speak(mutable(sentence));

/** Calls `make`, which speaks a sentence and stores its speech, for each of `missing`: some at the same time. */
async function speakEach(
  capabilities: Capabilities<LogCapability>,
  missing: readonly MissingSpeech[],
  make: (one: MissingSpeech) => Promise<unknown>,
): Promise<void> {
  let next = 0;
  let done = 0;
  const work = async (): Promise<void> => {
    for (let at = next++; at < missing.length; at = next++) {
      await make(missing[at] ?? fault("no sentence"));
      done += 1;
      capabilities.log.progress?.(`narrated ${String(done)}/${String(missing.length)} sentences`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, missing.length) }, work));
}

/** The speech of a site: the key of each sentence, and the file of the times of each video by each of its voices. */
export interface SiteNarration {
  speech: MissingSpeech[];
  times: TimesFile[];
}

/** Makes the speech that the site of `listed` needs, each one time, and its times. The narrator of the CLI keeps the
 * speech (`engineSpeech`). */
export async function narrateSite(
  capabilities: Capabilities<AssetsCapability | LogCapability | NarratorCapability | RunStorageCapability>,
  { language, picks, cues }: Listed,
): Promise<SiteNarration> {
  const { tts } = await getEngineMemoized(capabilities);
  const voices = [...picks].map(([video, { prebuiltVoices }]): [string, string[]] => [video, [...prebuiltVoices]]);
  const said = cues.map(({ video, sentences }): [string, Sentence[]] => [video, sentences.map(mutable)]);
  const speech = tts.siteSpeech(language, voices, said);
  const clocks: [string, SpeechClock][] = [];
  await speakEach(capabilities, speech, async ({ hash, key }) => {
    const { samples, words } = await engineSpeech(capabilities, key);
    clocks.push([hash, { samples: samples.length, words }]);
  });
  return { speech, times: tts.siteTimes(language, voices, said, clocks) };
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
  const catalog = await getCatalogMemoized(capabilities);
  const hashes = new Set<string>();
  for (const { hash, key } of missing) {
    if (tts.speechHash(key.voice, key.language, mutable(key.sentence)) !== hash)
      return fault(`wrong speech hash ${hash}`, "use the version of aula that made the site");
    if (hashes.has(hash)) return fault(`duplicate speech ${hash}`);
    hashes.add(hash);
  }
  await capabilities.fs.mkdir(folder, { recursive: true });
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
  /** The speech of `key`, as the catalogue says that a host makes it. */
  const speak = (key: SpeechKey): Promise<SentenceSpeech> => {
    const { voice, language, sentence } = key;
    switch (catalogVoice(catalog, voice).cloud) {
      case "engine":
        return engineSpeech(capabilities, key);
      case "server": {
        const reference = capabilities.narrator.of(site.defaultVoice(language), language);
        return warpedSpeech(capabilities, mutable(sentence), sound(voice), reference);
      }
      default:
        return fault(`aula narrate cannot make the speech of ${voice}`, "name a voice whose speech the host makes");
    }
  };
  await speakEach(capabilities, missing, async ({ hash, key }) =>
    capabilities.fs.writeFile(path.join(folder, hash), tts.speechBytes(await speak(key))),
  );
  capabilities.log.out(`aula narrate: ${String(missing.length)} sentences`);
}
