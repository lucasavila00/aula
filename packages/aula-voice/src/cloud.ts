// The cloud voice in the player of aula-cloud (ADR 03, a voice of the provider `cloud`): Cloudflare AI spoke each cue in the build of
// the commit (`aula site --narration`), and aula-cloud keeps the finished cue (its samples and its word
// times) by the hash of its key (`cueHash` of the engine). The player reads the finished cue of
// each cue: no voice runs in the page. Its predicted clock is aula-voice's, as for each voice.
// Only the page that aula-cloud serves has the cues (`CloudCuesCapability`, from the host data of
// the page, contract 1): another page has no cloud voice in its menu.

import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities, Capability } from "@beff/diy";
import {
  type AssetsCapability,
  catalogLanguage,
  catalogVoice,
  getCatalogMemoized,
  getEngineMemoized,
  once,
  type RunStorageCapability,
} from "aula-engine";

import { cueKeyOf, type Narrator, voiceNarrator } from "./narrator.ts";
import type { PhononCapability } from "./phonon.ts";
import { getAulaVoiceNarratorMemoized, speechNarrator } from "./speech-narrator.ts";

import { CORE } from "aula-engine/capability";
/** The build of aula that times the cues, kept in `runStorage`: the SHA-256 of the core modules of
 * the engine (aula-voice runs in it) and of the pinned weight files of aula-voice. An update of aula,
 * or a new build of the engine in a checkout, times each cue again. */
export function getCueBuildMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<string> {
  return once(capabilities, "cueBuild", async () => {
    const { tts } = await getEngineMemoized(capabilities);
    const core = await Promise.all(Object.values(CORE).map((url) => capabilities.assets.packaged(url)));
    return tts.cueBuild(core);
  });
}

/** The finished cues of the build of a page of aula-cloud. */
export interface CloudCues {
  /** The voice of the cue keys: the model and the voice of the install. */
  voice: string;
  /** The build of aula that made the cues (`getCueBuildMemoized` of the build). */
  build: string;
  /** The bytes of the finished cue whose key has the hash `hash`. */
  read(hash: string): Promise<Uint8Array>;
}

/** The finished cues of the page: a page that aula-cloud does not serve has none (an error). */
export type CloudCuesCapability = Capability<"cloudCues", () => Promise<CloudCues>>;

/** The default aula voice of `language`: the reference of the predicted clock of the cloud voice. */
function getCloudReferenceMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  language: NarrationLanguage,
): Promise<Narrator> {
  return once(capabilities, `cloud-reference:${language}`, async () => {
    const catalog = await getCatalogMemoized(capabilities);
    return getAulaVoiceNarratorMemoized(capabilities, catalogLanguage(catalog, language).defaultVoice, language);
  });
}

/** The narrator of the cloud voice speaking `language`, kept in `runStorage`: each speech is the
 * finished cue of its key. Its predicted clock is aula-voice's. */
function getCloudNarratorMemoized(
  capabilities: Capabilities<AssetsCapability | CloudCuesCapability | RunStorageCapability>,
  language: NarrationLanguage,
): Narrator {
  return once(capabilities, `cloud-narrator:${language}`, () => {
    return speechNarrator(
      async (words, text) => {
        const cues = await capabilities.cloudCues();
        const { tts } = await getEngineMemoized(capabilities);
        const { sampleRate } = await getCatalogMemoized(capabilities);
        const hash = tts.cueHash(cues.build, cueKeyOf(cues.voice, language, words, text));
        const { samples, clock } = tts.readFinishedCue(await cues.read(hash));
        return {
          _tag: "Right" as const,
          right: {
            samples,
            sampleRate,
            words: clock.words,
            sentences: clock.sentences,
            sounds: clock.sounds,
            spoken: clock.spoken,
          },
        };
      },
      async (words, text) => (await getCloudReferenceMemoized(capabilities, language)).predict(words, text),
    );
  });
}

/** The narrator of `voice` speaking `language` in a worker of the player: a cloud voice reads the
 * finished cues of the page, another voice is `voiceNarrator`. */
export function playerNarrator(
  capabilities: Capabilities<AssetsCapability | CloudCuesCapability | PhononCapability | RunStorageCapability>,
  voice: string,
  language: NarrationLanguage,
): Narrator {
  const narrator = async (): Promise<Narrator> =>
    catalogVoice(await getCatalogMemoized(capabilities), voice).provider === "cloud"
      ? getCloudNarratorMemoized(capabilities, language)
      : voiceNarrator(capabilities, voice, language);
  return {
    speak: async (words, text) => (await narrator()).speak(words, text),
    time: async (words, text) => (await narrator()).time(words, text),
    tryTime: async (words, text) => (await narrator()).tryTime(words, text),
    predict: async (words, text) => (await narrator()).predict(words, text),
  };
}
