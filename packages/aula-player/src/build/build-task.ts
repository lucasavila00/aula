// The build task of the player's pool (src/pool/): it runs the build of the videos off the page's
// thread (host.ts). The page runs `open` one time, with the affinity "build": the build then lives
// in that worker, and talks with the page on the port that `open` gets, not in tasks. It asks the
// page for the clock and the speech of each cue on a second port (narrator/port.ts): the page runs
// each cue as a task on the pool. So the build never puts a task on the pool and waits for it.
//
// It makes the capabilities of the build from the worker's globals: the files of the bundle are
// modules at their URLs in the site. An error that no code handles goes to the handler of the pool worker, which
// gives it to the page with its stack as the browser gives it.

import { Capabilities } from "@beff/diy";
import type { AssetsCapability, RunStorageCapability, TexCapability } from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";
import type { LoadFile } from "aula-project";
import type { VoiceChoice } from "aula-voice";

import { type NarratorWorkers, portNarrator } from "../narrator/port.ts";
import { type BuildWorkerCapabilities, type BuildWorkerIo, buildHost, hostedUrl } from "./host.ts";
import type { FilesAnswer, FilesQuestion, FromBuild, ToBuild } from "./protocol.ts";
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
}

/** Starts the build in this worker: it lives with the worker, on the ports of `start`. It makes
 * the bag of the build one time, from the I/O of the worker and the ports. */
export function open(
  capabilities: Capabilities<AssetsCapability | ClockCapability | RunStorageCapability | TexCapability>,
  start: BuildStart,
): Promise<void> {
  const { port, folder } = start;
  const post = (message: FromBuild, transfer: Transferable[]): void => {
    port.postMessage(message, transfer);
  };
  /** The questions about the page's files that wait for their answer, by their id. */
  let asked = 0;
  const answers = new Map<number, (answer: FilesAnswer) => void>();
  /** The last snapshot of the page's files that the build asked about: the stems of the music
   * come from it, as a change of the workspace (`aula web`) can list other stems. */
  let tree = 0;
  // The files of the bundle, by their paths from the site root (`code/…`, ADR 16): the site root
  // is two folders above the build's folder, `assets/<id>/`. Each file imports the provided
  // packages of this build by a relative URL (`aula site` links them), so it shares this
  // worker's engine.
  const root = new URL("../../", folder);
  const modules: LoadFile = async (path) => {
    const url = new URL(path, root).href;
    return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
  };
  /** The stems of the music beds, at their URLs in the site bundle: the copy in the Cache
   * Storage, or a download that is checked and then kept (src/asset-cache.ts). */
  const store = { caches: typeof caches === "undefined" ? undefined : caches, subtle: crypto.subtle };
  const build: BuildWorkerCapabilities = Capabilities.create<BuildWorkerIo>({
    assets: capabilities.assets,
    clock: capabilities.clock,
    runStorage: capabilities.runStorage,
    tex: capabilities.tex,
    voice: portNarrator(start.narrator, start.workers),
    workspace: (at: number, question: FilesQuestion): Promise<FilesAnswer> => {
      tree = Math.max(tree, at);
      const id = asked++;
      const { promise, resolve } = Promise.withResolvers<FilesAnswer>();
      answers.set(id, resolve);
      post({ kind: "files", id, tree: at, question }, []);
      return promise;
    },
    modules,
    stage: (stage) => {
      post({ kind: "stage", stage }, []);
    },
    musicStems: (files, loaded) =>
      hostedStems(
        build,
        store,
        (at) => fetch(at),
        (file) => hostedUrl(build, tree, file),
        files,
        loaded,
      ),
  });
  const host = buildHost(
    build,
    post,
    (message, transfer) => {
      start.slidePort.postMessage(message, transfer);
    },
    start.voices,
  );
  port.addEventListener("message", (event: MessageEvent<ToBuild>) => {
    const message = event.data;
    if (message.kind !== "files") {
      host(message);
      return;
    }
    const answer = answers.get(message.id);
    answers.delete(message.id);
    answer?.(message.answer);
  });
  port.start();
  return Promise.resolve();
}
