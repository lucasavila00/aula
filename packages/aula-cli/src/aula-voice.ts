// The narrators of the CLI: the voices of aula-voice, with their files in the asset cache and the cue
// times kept from run to run.

import type { HttpCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import { type AssetsCapability, fault, getEngineMemoized, type RunStorageCapability } from "aula-engine";
import { type Narrator, type Narrators, type PhononCapability, voiceNarrator } from "aula-voice";
import { checkVoiceFiles, keptPredict, keptTryTime, type FsCapability } from "aula-voice/program";

import { getCloud } from "./cloud.ts";

/** What the narrators of the CLI use. */
type NarratingCapabilities = Capabilities<
  AssetsCapability | FsCapability | HttpCapability | PhononCapability | RunStorageCapability
>;

/** The `narrator` of the CLI: the files of the voices are in the asset cache `cache` (from their
 * hosts, or from the aula-cloud install of the run: `getCloud`), and the cue times are kept in the
 * folder `cues`, so a kept cue is not timed again. A narrator checks its files before its first cue. */
export function keptNarrators(capabilities: NarratingCapabilities, cache: string, cues: string): Narrators {
  const files = async (voice: string, language: NarrationLanguage) =>
    checkVoiceFiles(capabilities, cache, await getCloud(capabilities), voice, language);
  const ready = async (voice: string, language: NarrationLanguage): Promise<Narrator> => {
    const result = await files(voice, language);
    if (result._tag === "Left") {
      const { site } = await getEngineMemoized(capabilities);
      const { hint, message } = site.downloadError(result.left.url, result.left.reason);
      fault(message, hint);
    }
    return voiceNarrator(capabilities, voice, language);
  };
  return {
    of: (voice, language) => ({
      speak: async (words, text) => (await ready(voice, language)).speak(words, text),
      time: async (words, text) => (await ready(voice, language)).time(words, text),
      tryTime: (words, text) =>
        keptTryTime(capabilities, cues, voice, language, words, text, async () =>
          (await ready(voice, language)).tryTime(words, text),
        ),
      // The predicted clock is aula-voice's, whatever the voice: it needs only the weight file of the
      // language.
      predict: (words, text) =>
        keptPredict(capabilities, cues, language, words, text, async () => {
          const { site } = await getEngineMemoized(capabilities);
          return (await ready(site.defaultVoice(language), language)).predict(words, text);
        }),
    }),
    files,
  };
}
