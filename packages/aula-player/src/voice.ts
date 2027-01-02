// The voice of a page whose browser speaks (@beff/aula-voice): the page starts its worker and reads its weight file. The voice
// speaks for the paint worker, which has the other port of the channel.

import { keptFile, openVoice } from "@beff/aula-voice/prepared";
import type { Capabilities } from "@beff/diy";
import { fault, once, type RunStorageCapability } from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";
import type { PageFile } from "aula-engine/site";

import type { PageAssetsCapability, PageCapability, ThreadCapability } from "./capabilities.ts";
import { getRunningMemoized } from "./workers/page-workers.ts";

/** The channel between the voice worker (`port1`) and the paint worker (`port2`). */
export const getVoiceChannelMemoized = (
  capabilities: Capabilities<PageCapability | RunStorageCapability>,
): MessageChannel => once(capabilities, "voice-channel", () => capabilities.page.channel());

/** Starts the voice of the weight file `file`, one time: the app calls it when it opens a video. On a page that plays a
 * video, the request for the file (`assets.voice`: the inline script in the page's head, `voiceScript` of `early.ts`)
 * started at the first byte of the HTML. */
export const getVoiceStartedMemoized = (
  capabilities: Capabilities<
    ClockCapability | PageAssetsCapability | PageCapability | RunStorageCapability | ThreadCapability
  >,
  file: PageFile,
): Promise<void> =>
  once(capabilities, "voice", () => {
    const { cache, voice } = capabilities.assets;
    const request = voice ?? fault("the page has no request for the weight file of its voice", "report it");
    const { start, voice: at } = capabilities.thread;
    const script = at ?? fault("this page has no voice worker", "report it");
    const { opened, stop } = openVoice({
      worker: start(script, "aula-voice"),
      script: script.href,
      after: capabilities.clock.after,
      weights: keptFile(cache, file, request()),
      port: getVoiceChannelMemoized(capabilities).port1,
      failed: (error) => {
        throw error;
      },
    });
    getRunningMemoized(capabilities).push({ stop });
    return opened;
  });
