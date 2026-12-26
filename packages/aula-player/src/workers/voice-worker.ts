// The voice worker of a page whose browser speaks, an entry file: the entry chunk `voice-worker` of the app's build
// (vite.ts). Its one job is to speak (src/voice/voice-task.ts). A page whose sounds are files does not load it.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import { type AssetsCapability, fault } from "aula-engine";

import { open } from "../voice/voice-task.ts";
import { serveWorker } from "./serve.ts";
import { compileWasm } from "./wasm.ts";
import { workerHttp, workerScope } from "./worker-scope.ts";

/** The functions of this worker. */
const FUNCTIONS = { open };
export type VoiceFunctions = typeof FUNCTIONS;

const capabilities = Capabilities.create<AssetsCapability>({
  assets: {
    wasm: (url) => compileWasm(url.href, workerHttp),
    hosted: (file) => Promise.resolve({ _tag: "Left", left: `the page gives the weight file, not ${file.name}` }),
  },
});

serveWorker(capabilities, workerScope, FUNCTIONS, () => fault("the voice worker takes no module", "report it"));
