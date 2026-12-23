// A pre-narrator reads finished cues from the host, and so does `aula export --host-url`. A live
// voice speaks locally.
import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities, Capability } from "@beff/diy";
import {
  type AssetsCapability,
  catalogLanguage,
  getCatalogMemoized,
  getEngineMemoized,
  once,
  type RunStorageCapability,
} from "aula-engine";

import { cueKeyOf, type Narrator, type Speech, type TextCue, voiceNarrator } from "./narrator.ts";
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
  /** The bytes of the finished cue whose key has the hash `hash`. */
  read(hash: string): Promise<Uint8Array>;
}

/** The finished cues of the page: a page that aula-cloud does not serve has none (an error). */
export type CloudCuesCapability = Capability<"cloudCues", () => Promise<CloudCues>>;

/** The default aula voice of `language`: the reference of the predicted clock of a prepared voice. */
function getCloudReferenceMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  language: NarrationLanguage,
): Promise<Narrator> {
  return once(capabilities, `cloud-reference:${language}`, async () => {
    const catalog = await getCatalogMemoized(capabilities);
    return getAulaVoiceNarratorMemoized(capabilities, catalogLanguage(catalog, language).defaultVoice, language);
  });
}

/** The speech of the cue `words` of `voice`: its finished cue, whose bytes `read` gives for the hash
 * of its key (contract 2). */
export async function finishedSpeech(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  voice: string,
  language: NarrationLanguage,
  words: readonly string[],
  text: TextCue,
  read: CloudCues["read"],
): Promise<Speech> {
  const { tts } = await getEngineMemoized(capabilities);
  const { sampleRate } = await getCatalogMemoized(capabilities);
  const hash = tts.cueHash(await getCueBuildMemoized(capabilities), cueKeyOf(voice, language, words, text));
  const { samples, seconds, clock } = tts.readFinishedCue(await read(hash));
  return {
    samples,
    sampleRate,
    seconds,
    words: clock.words,
    sentences: clock.sentences,
    sounds: clock.sounds,
    spoken: clock.spoken,
  };
}

/** The narrator of the prepared voice `voice` speaking `language`, kept in `runStorage`: each speech is the
 * finished cue of its key. Its predicted clock is aula-voice's. */
function getCloudNarratorMemoized(
  capabilities: Capabilities<AssetsCapability | CloudCuesCapability | RunStorageCapability>,
  language: NarrationLanguage,
  voice: string,
): Narrator {
  return once(capabilities, `cloud-narrator:${language}:${voice}`, () => {
    return speechNarrator(
      async (words, text) => {
        const cues = await capabilities.cloudCues();
        const right = await finishedSpeech(capabilities, voice, language, words, text, (hash) => cues.read(hash));
        return { _tag: "Right" as const, right };
      },
      async (words, text) => (await getCloudReferenceMemoized(capabilities, language)).predict(words, text),
    );
  });
}

/** The narrator of `voice` speaking `language` in a worker of the player: a voice that the
 * host prepared (`preNarrated`) reads the finished cues of the page, another voice is `voiceNarrator`. */
export function playerNarrator(
  capabilities: Capabilities<AssetsCapability | CloudCuesCapability | PhononCapability | RunStorageCapability>,
  voice: string,
  language: NarrationLanguage,
): Narrator {
  const narrator = (text: { preNarrated?: boolean | null | undefined }): Narrator =>
    text.preNarrated === true
      ? getCloudNarratorMemoized(capabilities, language, voice)
      : voiceNarrator(capabilities, voice, language);
  return {
    speak: (words, text) => narrator(text).speak(words, text),
    time: (words, text) => narrator(text).time(words, text),
    tryTime: (words, text) => narrator(text).tryTime(words, text),
    predict: (words, text) => narrator(text).predict(words, text),
  };
}
