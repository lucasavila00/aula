// The build task of the player's pool (src/pool/): it runs the build of the videos off the page's
// thread (host.ts). The page runs `open` one time, with the affinity "build": the build then lives
// in that worker, and talks with the page on the port that `open` gets, not in tasks. It asks the
// page for the clock and the speech of each cue on a second port (narrator/port.ts): the page runs
// each cue as a task on the pool. So the build never puts a task on the pool and waits for it.
//
// It makes the capabilities of the build from the worker's globals: Blob-URL modules for workspace
// bundles, and a lazy `esbuild-wasm` `Bundler` that is only dynamically imported when the viewer
// opens a `.zip` file. An error that no code handles goes to the handler of the pool worker, which
// gives it to the page with its stack at the original places of the workspace's files.

import { type Bundler, SOURCE_PREFIX } from "@beff/aula-bundle";
import { musicPath, stemSamples } from "@beff/aula-narration";
import type { ModulesLike, MusicLike, VoiceChoice } from "@beff/aula-project";

import { assetResponse, keepAsset } from "../asset-cache.ts";
import { registerSourceMap } from "./frames.ts";
import { buildHost } from "./host.ts";
import type { FromBuild, ToBuild } from "./protocol.ts";

/** Bundles as modules: a Blob URL each, its frames mapped through its source map. */
const modules: ModulesLike = {
  load: async ({ code, map }) => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    registerSourceMap(url, map, SOURCE_PREFIX);
    return { url, exports: (await import(/* @vite-ignore */ url)) as unknown };
  },
};

let bundlerPromise: Promise<Bundler> | null = null;

/** Lazily imports and initializes `esbuild-wasm` only when needed (opening a `.zip` file). */
function loadBrowserBundler(): Promise<Bundler> {
  bundlerPromise ??= (async () => {
    const start = performance.now();
    const [esbuild, wasm] = await Promise.all([import("esbuild-wasm"), import("esbuild-wasm/esbuild.wasm?url")]);
    // This worker's own thread: esbuild needs no worker of its own.
    await esbuild.initialize({ wasmURL: wasm.default, worker: false });
    console.log(`aula: esbuild loaded in ${((performance.now() - start) / 1000).toFixed(1)} s`);
    return esbuild;
  })();
  return bundlerPromise;
}

/** What the page gives the build. */
export interface BuildStart {
  /** The port to the page: the messages of build/protocol.ts. */
  port: MessagePort;
  /** The port to the page's narrator (narrator/port.ts). */
  narrator: MessagePort;
  /** The player's setting of the voice, and the voices that the page can run. */
  voices: VoiceChoice;
  /** The URL of the build's folder, `assets/<id>/`: the entry chunks `aula.js` and
   * `aula-method.js` are in it, and the music is two folders up. */
  folder: string;
}

/** Starts the build in this worker: it lives with the worker, on the ports of `start`. */
export function open(_worker: unknown, start: BuildStart): Promise<void> {
  const { port, folder } = start;
  /** The stems of the music beds: files at `musicPath` from the page's root, two folders up from
   * the build's folder. `aula web` serves them from the model cache, and `aula site` writes them
   * there. Each is the copy in the Cache Storage, or a download that is checked and then kept
   * (src/asset-cache.ts). */
  const music: MusicLike = {
    stems: async (files) => {
      const stems: Int16Array[] = [];
      const store = { caches: typeof caches === "undefined" ? undefined : caches, subtle: crypto.subtle };
      for (const file of files) {
        const url = new URL(`../../${musicPath(file)}`, folder);
        const response = await assetResponse(store, url.href, (at) => fetch(at));
        if (!response.ok) return { _tag: "Left", left: `${url.pathname}: HTTP ${String(response.status)}` };
        const bytes = new Uint8Array(await response.arrayBuffer());
        const checked = await keepAsset(store, url.href, bytes, file.sha256);
        if (checked._tag === "Left") return checked;
        stems.push(stemSamples(bytes, file.path));
      }
      return { _tag: "Right", right: stems };
    },
  };
  const host = buildHost({
    post: (message: FromBuild, transfer: Transferable[]) => {
      port.postMessage(message, transfer);
    },
    bundler: loadBrowserBundler,
    modules,
    // The packages that the page provides: the workspace's bundles import them by these URLs, so
    // they share this worker's engine.
    player: {
      "@beff/aula": new URL("./aula.js", folder).href,
      "@beff/aula-method": new URL("./aula-method.js", folder).href,
    },
    music,
    narrator: start.narrator,
    voices: start.voices,
  });
  port.addEventListener("message", (event: MessageEvent<ToBuild>) => {
    host(event.data);
  });
  port.start();
  return Promise.resolve();
}
