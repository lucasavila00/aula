// The videos of the page (host.ts) on its paint worker. The page runs `open` one time: the videos then live in the worker,
// and talk with the page on the port that `open` gets.

import { voiceAt } from "@beff/aula-voice/prepared";
import type { Capabilities } from "@beff/diy";

import type { PageStart } from "../page-start.ts";
import { type PaintIo, videosHost } from "./host.ts";
import type { ToVideos } from "./protocol.ts";

/** What the page gives the videos. */
export interface VideosStart {
  /** The port to the page: the messages of protocol.ts. */
  port: MessagePort;
  /** The start of the page. */
  start: PageStart;
  /** The port to the voice worker. Null: each sound is a file. */
  voice: MessagePort | null | undefined;
  /** The absolute URL of each stem of the music, by its SHA-256. */
  stems: ReadonlyMap<string, string>;
}

/** Opens the videos in this worker, on the ports of `given`. */
export function open(capabilities: Capabilities<PaintIo>, given: VideosStart): Promise<void> {
  const { port, start, voice, stems } = given;
  const host = videosHost(capabilities, {
    start,
    voice: voice == null ? null : voiceAt(voice),
    stems,
    post: (message, transfer) => {
      port.postMessage(message, transfer);
    },
  });
  port.addEventListener("message", (event: MessageEvent<ToVideos>) => {
    host(event.data);
  });
  port.start();
  return Promise.resolve();
}
