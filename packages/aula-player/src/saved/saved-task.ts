// The videos of the page (host.ts) on its paint worker. The page runs `open` one time: the videos then live in the worker,
// and talk with the page on the port that `open` gets.

import type { Capabilities } from "@beff/diy";
import type { SavedSite } from "aula-engine/contract";

import { slideChapter } from "../render/render-task.ts";
import { voiceAt } from "../voice/protocol.ts";
import { type PaintIo, videosHost } from "./host.ts";
import type { ToVideos } from "./protocol.ts";

/** What the page gives the videos. */
export interface VideosStart {
  /** The port to the page: the messages of protocol.ts. */
  port: MessagePort;
  /** The voices and the files of each video, with the URL of their folder absolute. */
  site: SavedSite;
  /** The port to the voice worker. Null: each sound is a file. */
  voice: MessagePort | null | undefined;
  /** The absolute URL of each hosted file of the site, by its SHA-256. */
  hosted: ReadonlyMap<string, string>;
}

/** Opens the videos in this worker, on the ports of `start`. */
export function open(capabilities: Capabilities<PaintIo>, start: VideosStart): Promise<void> {
  const { port, site, voice, hosted } = start;
  const host = videosHost(capabilities, {
    site,
    voice: voice == null ? null : voiceAt(voice),
    hosted,
    post: (message, transfer) => {
      port.postMessage(message, transfer);
    },
    slides: (chapter) => {
      slideChapter(capabilities, chapter);
    },
  });
  port.addEventListener("message", (event: MessageEvent<ToVideos>) => {
    host(event.data);
  });
  port.start();
  return Promise.resolve();
}
