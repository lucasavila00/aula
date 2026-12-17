// aula-voice's weight file as a capability of the page (`VoiceWeightsCapability`). The head
// script started its request on a page that plays a video (src/narrator/early.ts); the first call
// reads it (and starts it on another page), and the splash shows the download.

import { Capabilities } from "@beff/diy";
import type { LaziesCapability } from "aula-engine";

import type { Splash } from "../splash/splash.ts";
import type { VoiceWeightsCapability } from "../pool/pool-browser.ts";

/** The capability of the weight file: a lazy of `capabilities.lazies` that `read`s it one time,
 * with its progress on `splash`. */
export function voiceWeights(
  capabilities: Capabilities<LaziesCapability>,
  read: (progress: (received: number, total: number) => void) => Promise<Uint8Array<ArrayBuffer>>,
  splash: Pick<Splash, "voice">,
): Capabilities<VoiceWeightsCapability> {
  return Capabilities.create<VoiceWeightsCapability>({
    getVoiceWeights: capabilities.lazies.async(async () => {
      splash.voice("download", 0, null);
      const bytes = await read((received, total) => {
        splash.voice("download", received, total);
      });
      splash.voice("downloaded", bytes.length, bytes.length);
      return bytes;
    }),
  });
}
