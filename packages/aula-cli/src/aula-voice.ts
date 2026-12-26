// The narrators of the CLI: the live voice of each language, which the program runs in native code (`nativeVoice`). The files
// of the voices, their speech and the predicted times are in the asset cache, from run to run.

import type { HttpCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  fault,
  getEngineMemoized,
  once,
  type PinnedFile,
  Problems,
  type RunStorageCapability,
} from "aula-engine";
import type { Narrators } from "aula-voice";
import { checkVoiceFiles, type FsCapability, hostedPath } from "aula-voice/program";

import type { EnvCapability, NativeVoiceCapability, VoiceCall } from "./capabilities.ts";
import { getCloud } from "./cloud.ts";
import { cliVersion } from "./package.ts";

/** What the narrators of the CLI use. */
type NarratingCapabilities = Capabilities<
  AssetsCapability | EnvCapability | FsCapability | HttpCapability | NativeVoiceCapability | RunStorageCapability
>;

/** The value of an answer of the native code. */
function valueOf<T>(answer: Either<Diagnostic, T>): T {
  if (answer._tag === "Left") throw new Problems([answer.left]);
  return answer.right;
}

/** The `narrator` of the CLI: the files of the live voices are in the asset cache `cache` (from their
 * hosts, or from the aula-cloud install of the run: `getCloud`), and so are the speech and the predicted
 * time of each sentence: a kept sentence is not made again. A narrator gets its files before its first
 * sentence. */
export function keptNarrators(capabilities: NarratingCapabilities, cache: string): Narrators {
  const files = async (language: NarrationLanguage) =>
    checkVoiceFiles(capabilities, cache, getCloud(capabilities), language);
  /** The path of the model file `file`. */
  const pathOf = async (file: PinnedFile | null | undefined, what: string): Promise<string> => {
    const got = await hostedPath(capabilities, cache, getCloud(capabilities), file ?? fault(`no ${what}`, "report it"));
    return got._tag === "Left" ? fault(got.left) : got.right;
  };
  const getVoiceMemoized = (language: NarrationLanguage): Promise<VoiceCall> =>
    once(capabilities, `voice:${language}`, async () => {
      const { catalog, site } = await getEngineMemoized(capabilities);
      const result = await files(language);
      if (result._tag === "Left") {
        const { hint, message } = site.downloadError(result.left.url, result.left.reason);
        fault(message, hint);
      }
      const model = catalog.textModels.find((one) => one.language === language);
      return {
        language,
        voice: await pathOf(site.voiceFiles(language)[0], `weight file for ${language}`),
        g2p: await pathOf(model?.files[0], `text model of ${language}`),
        cache,
        version: await cliVersion(capabilities),
      };
    });
  return {
    of: (language) => ({
      speak: async (sentence) => {
        const spoken = await capabilities.nativeVoice.speak(await getVoiceMemoized(language), sentence);
        const { samples, words } = valueOf(spoken);
        return { samples, words: Uint32Array.from(words) };
      },
      measure: async (sentences, pause) =>
        valueOf(await capabilities.nativeVoice.measure(await getVoiceMemoized(language), sentences, pause)),
      predict: async (sentences, pause) =>
        valueOf(await capabilities.nativeVoice.predict(await getVoiceMemoized(language), sentences, pause)),
    }),
    files,
  };
}
