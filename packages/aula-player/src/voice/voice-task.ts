// The voice of a page whose browser speaks, in its own worker (src/workers/voice-worker.ts): the one copy of the voice
// model. It speaks one sentence at a time, for the paint worker.

import type { Capabilities } from "@beff/diy";
import type { AssetsCapability } from "aula-engine";
import { BrowserVoice } from "aula-engine/browser-voice";

import type { FromVoice } from "./protocol.ts";

/** Loads the voice of the weight file `weights`, and speaks each sentence that comes on `port`. */
export async function open(
  capabilities: Capabilities<AssetsCapability>,
  { weights, port }: { weights: Uint8Array<ArrayBuffer>; port: MessagePort },
): Promise<void> {
  const voice = await BrowserVoice.load(capabilities, weights);
  const post = (message: FromVoice, transfer: Transferable[]): void => {
    port.postMessage(message, transfer);
  };
  port.addEventListener("message", ({ data }: MessageEvent<Uint32Array>) => {
    const samples = voice.speak(data);
    post({ kind: "speech", samples }, [samples.buffer]);
  });
  port.start();
  post({ kind: "ready" }, []);
}
