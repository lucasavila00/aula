// The voice worker of a page whose browser speaks, an entry file: the entry chunk `voice-worker` of the app's build
// (vite.ts). `serveVoice` of @beff/aula-voice speaks there. A page whose sounds are files does not load it.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { serveVoice } from "@beff/aula-voice/prepared";

import { compileWasm } from "./wasm.ts";
import { workerHttp, workerScope } from "./worker-scope.ts";

serveVoice(workerScope, (url) => compileWasm(url.href, workerHttp));
