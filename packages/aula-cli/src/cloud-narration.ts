// Contract 2. The site gives the text and build of each cue. Only narrate makes speech.
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import type { BuildCue, BuildCueKey, NarratorPick } from "aula-engine/contract";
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
} from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { getCueBuildMemoized, cueKeyOf, type NarratorCapability, type Speech, warpedSpeech } from "aula-voice";
import type { EsbuildCapability } from "aula-project";
import type { SiteCapability } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";
import { texts } from "aula-video";

import type { RepositoryModulesCapability } from "./capabilities.ts";
import { withRepository } from "./repository-load.ts";

/** The cues that a build makes at the same time. */
const AT_ONCE = 4;

/** What the narration uses. */
type NarrateCapabilities = Capabilities<
  AssetsCapability | FsCapability | HttpCapability | LogCapability | NarratorCapability | RunStorageCapability
>;

interface Listed {
  cues: BuildCue[];
  picks: Map<string, NarratorPick>;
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
      const build = await getCueBuildMemoized(capabilities);
      const { site } = await getEngineMemoized(capabilities);
      const cues: Listed["cues"] = [];
      const picks = new Map<string, NarratorPick>();
      for (const video of built.loaded.videos) {
        const project = await resolveChapters(video, null);
        const { narrator, preNarrators } = project.theme.narration;
        picks.set(project.id, { narrator, preNarrators: preNarrators ?? [narrator] });
        // The clock of the times of the snapshot. The check kept the time of each cue.
        const reference = capabilities.narrator.of(site.defaultVoice(project.language), project.language);
        const script = narrationScript(capabilities, project, texts(project, built.host));
        for (const [chapter, spoken] of script.entries()) {
          for (const cue of spoken) {
            const { words, plain, sentences, sentencePause } = cue;
            const time = await reference.predict(words, cue);
            if (time.tag === "no-speech") return fault("the check passed a cue with no speech", "report it");
            cues.push({
              video: project.id,
              chapter,
              seconds: time.val.samples / time.val.sampleRate,
              key: { build, language: project.language, words, plain, sentences: Array.from(sentences), sentencePause },
            });
          }
        }
      }
      return { _tag: "Right", right: { picks, cues } };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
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
  const parsed = Parsers.MissingCues.safeParse(json.right);
  if (!parsed.success) return fault("invalid list of missing cues", "give the cue list of contract 2");
  const missing = parsed.data;
  const { site, tts } = await getEngineMemoized(capabilities);
  const build = await getCueBuildMemoized(capabilities);
  const catalog = await getCatalogMemoized(capabilities);
  const hashes = new Set<string>();
  for (const { hash, key, voice } of missing) {
    if (key.build !== build || tts.cueHash(build, cueKeyOf(voice, key.language, key.words, key)) !== hash)
      return fault(`wrong cue hash ${hash}`, "use the version of aula that made the site");
    if (hashes.has(hash)) return fault(`duplicate cue ${hash}`);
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
  /** The speech of the cue `key` of `voice`, as the catalogue says that a host prepares it. */
  const speak = (voice: string, key: BuildCueKey): Promise<Speech> => {
    switch (catalogVoice(catalog, voice).prepare) {
      case "engine":
        return capabilities.narrator.of(voice, key.language).speak(key.words, key);
      case "server": {
        const reference = capabilities.narrator.of(site.defaultVoice(key.language), key.language);
        return warpedSpeech(capabilities, key.words, key, sound(voice), reference);
      }
      default:
        return fault(`aula narrate cannot prepare ${voice}`, "name a voice that the host prepares");
    }
  };
  let next = 0;
  let done = 0;
  const work = async (): Promise<void> => {
    for (let at = next++; at < missing.length; at = next++) {
      const { key, voice, hash } = missing[at] ?? fault("no cue");
      const speech = await speak(voice, key);
      const bytes = tts.finishedCue({
        samples: speech.samples,
        clock: {
          samples: speech.samples.length,
          words: speech.words,
          sentences: speech.sentences,
          sounds: speech.sounds,
        },
      });
      await capabilities.fs.writeFile(path.join(folder, hash), bytes);
      done += 1;
      capabilities.log.progress?.(`narrated ${String(done)}/${String(missing.length)} cues`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, missing.length) }, work));
  capabilities.log.out(`aula narrate: ${String(done)} cues`);
}
