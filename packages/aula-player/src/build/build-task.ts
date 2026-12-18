// The build task of the player's pool (src/pool/): it runs the build of the videos off the page's
// thread (host.ts). The page runs `open` one time, with the affinity "build": the build then lives
// in that worker, and talks with the page on the port that `open` gets, not in tasks. It asks the
// page for the clock and the speech of each cue on a second port (narrator/port.ts): the page runs
// each cue as a task on the pool. So the build never puts a task on the pool and waits for it.
//
// The entry of the worker (pool-worker-main.ts) makes the one bag of capabilities: its four
// capabilities (`voice`, `workspace`, `modules` and `stage`) read the worker's slot of the build's
// ports. `open` fills the slot from `BuildStart`, then starts the build over that bag. An error
// that no code handles goes to the handler of the pool worker, which gives it to the page with its
// stack as the browser gives it.

import type { Capabilities, Capability } from "@beff/diy";
import type { VoiceChoice } from "aula-voice";

import type { NarratorWorkers } from "../narrator/port.ts";
import { type BuildWorkerIo, buildHost } from "./host.ts";
import type { FromBuild, ToBuild } from "./protocol.ts";

/** What the page gives the build. */
export interface BuildStart {
  /** The port to the page: the messages of build/protocol.ts. */
  port: MessagePort;
  /** The port to the render worker (#1324): a chapter's slides go straight there, over it,
   * with their buffers transferred; the page carries no chapter bytes. */
  slidePort: MessagePort;
  /** The port to the page's narrator (narrator/port.ts). */
  narrator: MessagePort;
  /** The player's setting of the voice, and the voices that the page can run. */
  voices: VoiceChoice;
  /** The workers of the page that speak the cues of each family of voices. */
  workers: NarratorWorkers;
  /** The URL of the build's folder, `assets/<id>/`: the entry chunks `aula.js` and
   * `aula-method.js` are in it. */
  folder: string;
}

/** The I/O of the worker that fills the build's slot of ports (`BuildStart`) in its bag. */
export type BuildPortsCapability = Capability<"ports", (start: BuildStart) => void>;

/** The capabilities that `open` reads: the build's bag and the I/O that gives it the build's
 * ports. */
export type BuildTaskIo = BuildWorkerIo | BuildPortsCapability;

/** Starts the build in this worker: it lives with the worker, on the ports of `start`. The worker
 * entry made the one bag with the build's capabilities; `open` gives it the ports, then starts
 * the build over it. */
export function open(capabilities: Capabilities<BuildTaskIo>, start: BuildStart): Promise<void> {
  const { port, slidePort } = start;
  capabilities.ports(start);
  const post = (message: FromBuild, transfer: Transferable[]): void => {
    port.postMessage(message, transfer);
  };
  const host = buildHost(
    capabilities,
    post,
    (message, transfer) => {
      slidePort.postMessage(message, transfer);
    },
    start.voices,
  );
  port.addEventListener("message", (event: MessageEvent<ToBuild>) => {
    const message = event.data;
    if (message.kind !== "files") host(message);
  });
  port.start();
  return Promise.resolve();
}
