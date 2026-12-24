// The task of the saved videos (host.ts) on the worker of a prebuilt page, as build-task.ts is the task of the build. The
// page runs `open` one time, on the worker of the render task: the saved videos then live there, and talk with the page on
// the port that `open` gets.

import type { Capabilities } from "@beff/diy";
import type { PrebuiltSite } from "aula-engine/contract";
import type { VoiceChoice } from "aula-voice";

import type { ToBuild } from "../build/protocol.ts";
import { type SavedIo, savedHost } from "./host.ts";

/** What the page gives the saved videos. */
export interface SavedStart {
  /** The port to the page: the messages of build/protocol.ts. */
  port: MessagePort;
  /** The port to the render task: the scenes of the slides go straight there. */
  slidePort: MessagePort;
  /** The voices and the files of each video, with the URL of their folder absolute. */
  site: PrebuiltSite;
  /** The player's setting of the voice. */
  voices: VoiceChoice;
}

/** Starts the saved videos in this worker, on the ports of `start`. */
export function open(capabilities: Capabilities<SavedIo>, start: SavedStart): Promise<void> {
  const { port, slidePort, site, voices } = start;
  const host = savedHost(
    capabilities,
    site,
    (message, transfer) => {
      port.postMessage(message, transfer);
    },
    (message, transfer) => {
      slidePort.postMessage(message, transfer);
    },
    voices,
  );
  port.addEventListener("message", (event: MessageEvent<ToBuild>) => {
    host(event.data);
  });
  port.start();
  return Promise.resolve();
}
