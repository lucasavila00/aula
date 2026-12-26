// The paint worker of the page, an entry file: the entry chunk `paint-worker` of the app's
// build (vite.ts). It has the videos (src/saved/) and the pictures (src/render/), with one module of the sampler. It
// has no engine and no code of a video.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import { memoryStorage } from "aula-engine";

import * as render from "../render/render-task.ts";
import { PAINT_TIMES } from "../render/protocol.ts";
import type { PaintIo } from "../saved/host.ts";
import * as saved from "../saved/saved-task.ts";
import { serveWorker } from "./serve.ts";
import { workerClock, workerHttp, workerScope } from "./worker-scope.ts";

/** The functions of this worker. */
const FUNCTIONS = {
  open: saved.open,
  scenePort: render.scenePort,
  slide: render.slide,
  stills: render.stills,
  take: render.take,
  thumbnail: render.thumbnail,
};
export type PaintFunctions = typeof FUNCTIONS;

/** The compiled sampler, from the page. */
const sampler = Promise.withResolvers<WebAssembly.Module>();

/** The values of this worker: they live as long as the worker. */
const runStorage = memoryStorage();

const capabilities = Capabilities.create<PaintIo>({
  runStorage,
  assets: {
    wasm: () => sampler.promise,
    hosted: (file) => Promise.resolve({ _tag: "Left", left: `the paint worker reads no hosted file (${file.name})` }),
  },
  clock: workerClock,
  http: workerHttp,
  kept: {
    // Not in the player lite, whose origin is opaque: it has no hosted file.
    get caches() {
      return isSecureContext ? caches : null;
    },
    subtle: crypto.subtle,
  },
});

// The milliseconds of each paint of the render task, for a benchmark (`pnpm bench:fps`).
Object.defineProperty(self, "aulaPaintTimes", { get: () => runStorage.get(PAINT_TIMES) });

serveWorker(capabilities, workerScope, FUNCTIONS, sampler.resolve);
