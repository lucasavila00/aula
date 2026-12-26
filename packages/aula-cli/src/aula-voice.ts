// The narrators of the CLI: the live voice of each language. Their files, their speech and the predicted times
// are in the asset cache, from run to run.

import type { HttpCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import { type AssetsCapability, fault, getEngineMemoized, once, type RunStorageCapability } from "aula-engine";
import { liveNarrator, type Narrator, type Narrators } from "aula-voice";
import { checkVoiceFiles, keptMeasured, keptSpeech, keptTime, type FsCapability } from "aula-voice/program";

import { getCloud } from "./cloud.ts";
import { cliVersion } from "./package.ts";

/** What the narrators of the CLI use. */
type NarratingCapabilities = Capabilities<AssetsCapability | FsCapability | HttpCapability | RunStorageCapability>;

/** The version of aula, read one time in a run: each sentence asks for it. */
const getVersionMemoized = (capabilities: Capabilities<FsCapability | RunStorageCapability>): Promise<string> =>
  once(capabilities, "aula-version", () => cliVersion(capabilities));

/** The `narrator` of the CLI: the files of the live voices are in the asset cache `cache` (from their
 * hosts, or from the aula-cloud install of the run: `getCloud`), and so are the speech and the predicted
 * time of each sentence: a kept sentence is not made again. A narrator checks its files before its first
 * sentence. */
export function keptNarrators(capabilities: NarratingCapabilities, cache: string): Narrators {
  const files = async (language: NarrationLanguage) =>
    checkVoiceFiles(capabilities, cache, await getCloud(capabilities), language);
  const ready = async (language: NarrationLanguage): Promise<Narrator> => {
    const result = await files(language);
    if (result._tag === "Left") {
      const { site } = await getEngineMemoized(capabilities);
      const { hint, message } = site.downloadError(result.left.url, result.left.reason);
      fault(message, hint);
    }
    return liveNarrator(capabilities, language);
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
