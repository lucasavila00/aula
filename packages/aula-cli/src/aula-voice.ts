// The narrators of the CLI: the live voice of each language, which the program runs in native code (`nativeVoice`). The program
// keeps the files of the voices, their speech and the predicted times in the asset cache, from run to run.

import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import { type Diagnostic, type Either, Problems, type RunStorageCapability, scriptCues } from "aula-engine";
import type { Narrators } from "aula-voice";

import type { EnvCapability, NativeVoiceCapability, VoiceCall } from "./capabilities.ts";
import { getCloud } from "./cloud.ts";

/** The value of an answer of the native code. */
function valueOf<T>(answer: Either<Diagnostic, T>): T {
  if (answer._tag === "Left") throw new Problems([answer.left]);
  return answer.right;
}

/** The `narrator` of the CLI. The files of the voices come from their hosts, or from the aula-cloud install of the run
 * (`getCloud`). */
export function keptNarrators(
  capabilities: Capabilities<EnvCapability | NativeVoiceCapability | RunStorageCapability>,
): Narrators {
  const callOf = (language: NarrationLanguage): VoiceCall => ({ language, cloud: getCloud(capabilities) });
  return {
    of: (language) => ({
      script: async (text) => {
        const script = valueOf(await capabilities.nativeVoice.script(callOf(language), text));
        return { ...script, cues: scriptCues(script) };
      },
      speak: async (sentence) => {
        const { samples, words } = valueOf(await capabilities.nativeVoice.speak(callOf(language), sentence));
        return { samples, words: Uint32Array.from(words) };
      },
      measure: async (sentences, pause) =>
        valueOf(await capabilities.nativeVoice.measure(callOf(language), sentences, pause)),
      predict: async (sentences, pause) =>
        valueOf(await capabilities.nativeVoice.predict(callOf(language), sentences, pause)),
    }),
    files: (language) => capabilities.nativeVoice.files(callOf(language)),
  };
}
