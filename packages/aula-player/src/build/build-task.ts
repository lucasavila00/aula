// The build task of the player's pool (src/pool/): it runs the build of the videos off the page's
// thread (host.ts). The page runs `open` one time, with the affinity "build": the build then lives
// in that worker, and talks with the page on the port that `open` gets, not in tasks. It asks the
// page for the clock and the speech of each cue on a second port (narrator/port.ts): the page runs
// each cue as a task on the pool. So the build never puts a task on the pool and waits for it.
//
// It makes the capabilities of the build from the worker's globals: Blob-URL modules for workspace
// bundles. An error that no code handles goes to the handler of the pool worker, which
// gives it to the page with its stack as the browser gives it.

import type { ModulesLike } from "aula-project";
import type { VoiceChoice } from "aula-voice";

import type { NarratorWorkers } from "../narrator/port.ts";

import { buildHost } from "./host.ts";
import type { FromBuild, ToBuild } from "./protocol.ts";
import { hostedStems } from "./stems.ts";

/** Bundles as modules: a Blob URL each. */
const modules: ModulesLike = {
  load: async ({ code }) => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
  },
};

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
export function open(_worker: unknown, start: BuildStart): Promise<void> {
  const { port, folder } = start;
  /** The stems of the music beds, from the host of the stems (`start.music`): the copy in the
   * Cache Storage, or a download that is checked and then kept (src/asset-cache.ts). */
  const store = { caches: typeof caches === "undefined" ? undefined : caches, subtle: crypto.subtle };
  const music = hostedStems(store, start.music, (at) => fetch(at));
  const host = buildHost({
    post: (message: FromBuild, transfer: Transferable[]) => {
      port.postMessage(message, transfer);
    },
    sendSlides: (message, transfer) => {
      start.slidePort.postMessage(message, transfer);
    },
    modules,
    // The packages that the page provides: the workspace's bundles import them by these URLs, so
    // they share this worker's engine.
    player: {
      "@beff/aula": new URL("./aula.js", folder).href,
      "@beff/aula-method": new URL("./aula-method.js", folder).href,
    },
    music,
    now: () => performance.now(),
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
