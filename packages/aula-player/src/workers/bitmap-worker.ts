// The bitmap worker of the page, an entry file: the entry chunk `bitmap-worker` of the app's build (vite.ts). Its one job
// is to make the bitmaps of the pictures of the video for the paint worker (src/render/bitmaps.ts).

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import { type AssetsCapability, memoryStorage, type RunStorageCapability } from "aula-engine";

import { serveBitmaps } from "../render/bitmaps.ts";
import { serveWorker } from "./serve.ts";
import { workerScope } from "./worker-scope.ts";

/** The functions of this worker. */
const FUNCTIONS = { link: serveBitmaps };
export type BitmapFunctions = typeof FUNCTIONS;

/** The compiled sampler, from the page. */
const sampler = Promise.withResolvers<WebAssembly.Module>();

const capabilities = Capabilities.create<AssetsCapability | RunStorageCapability>({
  runStorage: memoryStorage(),
  assets: {
    wasm: () => sampler.promise,
    hosted: (file) => Promise.resolve({ _tag: "Left", left: `the bitmap worker reads no hosted file (${file.name})` }),
  },
});

serveWorker(capabilities, workerScope, FUNCTIONS, sampler.resolve);
