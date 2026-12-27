// The narrators of the CLI: the program reads the texts of each language in native code (`nativeVoice`).

import type { Capabilities } from "@beff/diy";
import { Problems, type RunStorageCapability, scriptCues } from "aula-engine";
import type { Narrators } from "aula-voice";

import type { EnvCapability, NativeVoiceCapability } from "./capabilities.ts";
import { getCloud } from "./cloud.ts";

/** The `narrator` of the CLI. The model files come from their hosts, or from the aula-cloud install of the run
 * (`getCloud`). */
export function keptNarrators(
  capabilities: Capabilities<EnvCapability | NativeVoiceCapability | RunStorageCapability>,
): Narrators {
  return {
    of: (language) => ({
      script: async (text) => {
        const script = await capabilities.nativeVoice.script({ language, cloud: getCloud(capabilities) }, text);
        if (script._tag === "Left") throw new Problems([script.left]);
        return { ...script.right, cues: scriptCues(script.right) };
      },
    }),
  };
}
