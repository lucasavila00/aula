// The videos of the page as the page sees them (client.ts), made from the bag of the page on their first use and kept in
// its `runStorage`. They live in the paint worker (host.ts). On a page whose browser speaks, they get a port to the voice
// worker.

import type { Capabilities } from "@beff/diy";
import { fault, once, type RunStorageCapability } from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";

import type { FilesCapability, PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";
import { getVoiceChannelMemoized } from "../voice.ts";
import { getPaintWorkerMemoized } from "../workers/page-workers.ts";
import { type Videos, videosClient } from "./client.ts";

/** What the page gives the videos. */
export type VideosIo =
  | ClockCapability
  | FilesCapability
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | ThreadCapability;

/** The videos of the page, opened on their first use. */
export const getVideosMemoized = (capabilities: Capabilities<VideosIo>): Videos =>
  once(capabilities, "videos", () => {
    const channel = capabilities.page.channel();
    const { start, stems: getStems } =
      capabilities.files.files() ?? fault("the page has no files of a site", "report it");
    const voice = start.live == null ? null : getVoiceChannelMemoized(capabilities).port2;
    const open = async (): Promise<void> => {
      const stems = (await getStems?.()) ?? new Map<string, string>();
      await getPaintWorkerMemoized(capabilities).call("open", { port: channel.port1, start, voice, stems });
    };
    void open();
    return videosClient(channel.port2);
  });
