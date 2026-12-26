// The narrators of the CLI: the live voice of each language, which the program runs in native code (`nativeVoice`). The files
// of the voices, their speech and the predicted times are in the asset cache, from run to run.

import type { HttpCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  error,
  fault,
  getEngineMemoized,
  once,
  Problems,
  type RunStorageCapability,
  scriptCues,
} from "aula-engine";
import type { Narrators } from "aula-voice";
import { checkVoiceFiles, type FsCapability, hostedPath } from "aula-voice/program";

import type { EnvCapability, G2pCall, NativeVoiceCapability, VoiceCall } from "./capabilities.ts";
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
  const getG2pMemoized = (language: NarrationLanguage): Promise<G2pCall> =>
    once(capabilities, `g2p:${language}`, async () => {
      const { catalog } = await getEngineMemoized(capabilities);
      // The model is the first file of the row; its license files come after it.
      const [model] = catalog.textModels.find((one) => one.language === language)?.files ?? [];
      const file = model ?? fault(`the catalog has no text model of ${language}`);
      const got = await hostedPath(capabilities, cache, getCloud(capabilities), file);
      if (got._tag === "Right") return { language, g2p: got.right };
      throw new Problems([error(got.left, { code: "voice-download", hint: "check the network, and try again" })]);
    });
  const getVoiceMemoized = (language: NarrationLanguage): Promise<VoiceCall> =>
    once(capabilities, `voice:${language}`, async () => {
      const { site } = await getEngineMemoized(capabilities);
      const result = await files(language);
      if (result._tag === "Left") {
        const { hint, message } = site.downloadError(result.left.url, result.left.reason);
        fault(message, hint);
      }
      const [weights] = site.voiceFiles(language);
      const voice = await hostedPath(
        capabilities,
        cache,
        getCloud(capabilities),
        weights ?? fault(`no weight file for ${language}`, "report it"),
      );
      return {
        ...(await getG2pMemoized(language)),
        voice: voice._tag === "Left" ? fault(voice.left) : voice.right,
        cache,
        version: await cliVersion(capabilities),
      };
    });
  return {
    of: (language) => ({
      script: async (text) => {
        const script = valueOf(await capabilities.nativeVoice.script(await getG2pMemoized(language), text));
        return { ...script, cues: scriptCues(script) };
      },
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
