// The videos of the page as the page sees them (client.ts), made from the bag of the page on their first use and kept in
// its `runStorage`. They live in the paint worker (host.ts). On a page whose browser speaks, they get a port to the voice
// worker.

import type { Capabilities } from "@beff/diy";
import { fault, once, type RunStorageCapability } from "aula-engine";

import type {
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  ThreadCapability,
} from "../capabilities.ts";
import { pageData } from "../page-data.ts";
import { getVoiceChannelMemoized } from "../voice/start.ts";
import { getPaintWorkerMemoized } from "../workers/page-workers.ts";
import { type Videos, videosClient } from "./client.ts";

/** What the page gives the videos. */
export type VideosIo =
  | DocumentCapability
  | FilesCapability
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | ThreadCapability;

/** The videos of the page, opened on their first use. */
export const getVideosMemoized = (capabilities: Capabilities<VideosIo>): Videos =>
  once(capabilities, "videos", () => {
    const channel = capabilities.page.channel();
    const { live } = pageData(capabilities.document);
    const voice = live == null ? null : getVoiceChannelMemoized(capabilities).port2;
    const open = async (): Promise<void> => {
      const files = capabilities.files.files() ?? fault("the page has no files of a site", "report it");
      const [site, hosted] = await Promise.all([
        files.saved(),
        live == null ? new Map<string, string>() : files.hosted(),
      ]);
      await getPaintWorkerMemoized(capabilities).call("open", { port: channel.port1, site, voice, hosted });
    };
    void open();
    return videosClient(channel.port2);
  });
