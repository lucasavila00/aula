// The build task of the player's pool (src/pool/): it runs the build of the videos off the page's
// thread (host.ts). The page runs `open` one time, with the affinity "build": the build then lives
// in that worker, and talks with the page on the port that `open` gets, not in tasks. It asks the
// page for the clock and the speech of each cue on a second port (narrator/port.ts): the page runs
// each cue as a task on the pool. So the build never puts a task on the pool and waits for it.
//
// It makes the capabilities of the build from the worker's globals: the files of the bundle are
// modules at their URLs in the site. An error that no code handles goes to the handler of the pool worker, which
// gives it to the page with its stack as the browser gives it.

import type { Capabilities } from "@beff/diy";
import {
  type EngineCapability,
  type G2pCapability,
  Lazy,
  type TaggerCapability,
  type TexCapability,
} from "aula-engine";
import type { LoadFile } from "aula-project";
import type { VoiceChoice } from "aula-voice";

import type { NarratorWorkers } from "../narrator/port.ts";

import { buildHost } from "./host.ts";
import type { FromBuild, ToBuild } from "./protocol.ts";
import { hostedStems } from "./stems.ts";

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
  /** The host of the stems of the music (src/hosts.ts), as an absolute URL. */
  music: string;
}

/** Starts the build in this worker: it lives with the worker, on the ports of `start`. */
export function open(
  capabilities: Capabilities<EngineCapability | G2pCapability | TaggerCapability | TexCapability>,
  start: BuildStart,
): Promise<void> {
  const { port, folder } = start;
  // The lazies of the build: it lives with the worker, so its scope is never closed.
  const lazies = Lazy.scope();
  /** The stems of the music beds, from the host of the stems (`start.music`): the copy in the
   * Cache Storage, or a download that is checked and then kept (src/asset-cache.ts). */
  const store = { caches: typeof caches === "undefined" ? undefined : caches, subtle: crypto.subtle };
  const musicStems = hostedStems(store, start.music, (at) => fetch(at), lazies);
  // The files of the bundle, by their paths from the site root (`code/…`, ADR 16): the site root
  // is two folders above the build's folder, `assets/<id>/`. Each file imports the provided
  // packages of this build by a relative URL (`aula site` links them), so it shares this
  // worker's engine.
  const root = new URL("../../", folder);
  const load: LoadFile = async (path) => {
    const url = new URL(path, root).href;
    return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
  };
  const host = buildHost({
    post: (message: FromBuild, transfer: Transferable[]) => {
      port.postMessage(message, transfer);
    },
    sendSlides: (message, transfer) => {
      start.slidePort.postMessage(message, transfer);
    },
    load,
    musicStems,
    now: () => performance.now(),
    getEngine: capabilities.getEngine,
    getG2p: capabilities.getG2p,
    getTagger: capabilities.getTagger,
    tex: capabilities.tex,
    narrator: start.narrator,
    voices: start.voices,
    workers: start.workers,
  });
  port.addEventListener("message", (event: MessageEvent<ToBuild>) => {
    host(event.data);
  });
  port.start();
  return Promise.resolve();
}
