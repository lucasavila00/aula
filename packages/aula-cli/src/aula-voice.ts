// The narrators of the CLI: the live voice of each language. The program runs the model in native code
// (`nativeVoice`), and the engine does the rest: the tokens of a sentence and the places of its words. The files of the
// voices, their speech and the predicted times are in the asset cache, from run to run.

import type { HttpCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import {
  type AssetsCapability,
  fault,
  getEngineMemoized,
  type MeasuredSentence,
  once,
  type RunStorageCapability,
  type Sentence,
  textEngine,
  type VoiceCall,
} from "aula-engine";
import { type MeasuringNarrator, type Narrators, nothingToSay } from "aula-voice";
import { checkVoiceFiles, type FsCapability, hostedPath, keptMeasured, keptSpeech, keptTime } from "aula-voice/program";

import type { EnvCapability, NativeCall, NativeVoiceCapability } from "./capabilities.ts";
import { getCloud } from "./cloud.ts";
import { cliVersion } from "./package.ts";

/** What the narrators of the CLI use. */
type NarratingCapabilities = Capabilities<
  AssetsCapability | EnvCapability | FsCapability | HttpCapability | NativeVoiceCapability | RunStorageCapability
>;

/** The version of aula, read one time in a run: each sentence asks for it. */
const getVersionMemoized = (capabilities: Capabilities<FsCapability | RunStorageCapability>): Promise<string> =>
  once(capabilities, "aula-version", () => cliVersion(capabilities));

/** The narrator of `language` in native code: its live voice, whose weight file is in the asset cache `cache`. */
function nativeNarrator(
  capabilities: NarratingCapabilities,
  cache: string,
  language: NarrationLanguage,
): MeasuringNarrator {
  const callOf = async (sentence: Sentence, { g2p, tokens }: VoiceCall): Promise<NativeCall> => {
    const { site } = await getEngineMemoized(capabilities);
    const weights = site.voiceFiles(language)[0] ?? fault(`no weight file for ${language}`, "report it");
    const file = await hostedPath(capabilities, cache, await getCloud(capabilities), weights);
    if (file._tag === "Left") fault(file.left);
    return { file: file.right, tokens: [...tokens], g2p, text: sentence.plain };
  };
  const say = async (sentence: Sentence): Promise<MeasuredSentence> => {
    const { tts } = await textEngine(capabilities, language);
    const call = tts.voiceCallOf(sentence, language);
    if (call.tag === "err") throw nothingToSay(sentence);
    const { samples, sound, ...said } = await capabilities.nativeVoice.speak(await callOf(sentence, call.val));
    const frames = Uint32Array.from(said.frames);
    const speech = tts.placeSpeech(sentence, language, { samples, sound, frames });
    if (speech.tag === "err") throw nothingToSay(sentence);
    return { speech: speech.val, sound, tokens: call.val.tokens, frames };
  };
  return {
    speak: async (sentence) => (await say(sentence)).speech,
    measure: async (sentences, pause) => {
      const spoken = await Promise.all(sentences.map(say));
      return (await getEngineMemoized(capabilities)).tts.joinMeasured(spoken, pause);
    },
    predict: async (sentence) => {
      const { tts } = await textEngine(capabilities, language);
      const call = tts.voiceCallOf(sentence, language);
      if (call.tag === "err") return { tag: "no-speech", val: call.val };
      const frames = await capabilities.nativeVoice.durations(await callOf(sentence, call.val));
      return tts.placeTime(sentence, language, Uint32Array.from(frames));
    },
  };
}

/** The `narrator` of the CLI: the files of the live voices are in the asset cache `cache` (from their
 * hosts, or from the aula-cloud install of the run: `getCloud`), and so are the speech and the predicted
 * time of each sentence: a kept sentence is not made again. A narrator checks its files before its first
 * sentence. */
export function keptNarrators(capabilities: NarratingCapabilities, cache: string): Narrators {
  const files = async (language: NarrationLanguage) =>
    checkVoiceFiles(capabilities, cache, await getCloud(capabilities), language);
  const ready = async (language: NarrationLanguage): Promise<MeasuringNarrator> => {
    const result = await files(language);
    if (result._tag === "Left") {
      const { site } = await getEngineMemoized(capabilities);
      const { hint, message } = site.downloadError(result.left.url, result.left.reason);
      fault(message, hint);
    }
    return nativeNarrator(capabilities, cache, language);
  };
  return {
    of: (language) => ({
      speak: (sentence) =>
        keptSpeech(capabilities, cache, language, sentence, async () => (await ready(language)).speak(sentence)),
      measure: (sentences, pause) =>
        keptMeasured(capabilities, cache, language, sentences, pause, async () =>
          (await ready(language)).measure(sentences, pause),
        ),
      predict: async (sentence) =>
        keptTime(capabilities, cache, await getVersionMemoized(capabilities), language, sentence, async () =>
          (await ready(language)).predict(sentence),
        ),
    }),
    files,
  };
}
