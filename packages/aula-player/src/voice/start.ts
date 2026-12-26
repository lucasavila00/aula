// The page's side of the voice of a page whose browser speaks (voice-task.ts): the page reads its weight file, and gives
// it to the voice worker. The bytes move: only the worker has them.

import type { Capabilities } from "@beff/diy";
import { fault, once, type RunStorageCapability } from "aula-engine";
import type { PageWeights } from "aula-engine/site";

import { checkedFile } from "../asset-cache.ts";
import type { PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";
import { getVoiceWorkerMemoized } from "../workers/page-workers.ts";

/** The channel between the voice worker (`port1`) and the paint worker (`port2`). */
export const getVoiceChannelMemoized = (
  capabilities: Capabilities<PageCapability | RunStorageCapability>,
): MessageChannel => once(capabilities, "voice-channel", () => capabilities.page.channel());

/** Starts the voice of the weight file `file`, one time: the app calls it when it opens a video. On a page that plays a
 * video, the request for the file (`assets.voice`: the inline script in the page's head, `voiceScript` of `early.ts`)
 * started at the first byte of the HTML. */
export const getVoiceStartedMemoized = (
  capabilities: Capabilities<PageAssetsCapability | PageCapability | RunStorageCapability | ThreadCapability>,
  file: PageWeights,
): Promise<void> =>
  once(capabilities, "voice", async () => {
    const { cache, voice } = capabilities.assets;
    const request = voice ?? fault("the page has no request for the weight file of its voice", "report it");
    const worker = getVoiceWorkerMemoized(capabilities);
    const weights = await checkedFile(cache, file.url, request(), file.sha256);
    await worker.call("open", { weights, port: getVoiceChannelMemoized(capabilities).port1 });
  });
