// The worker of a prebuilt page, an entry file (pool-browser.ts starts it): the entry chunk `saved-worker` of the app's
// build (vite.ts). It takes the place of pool-worker.ts: it has the saved videos (saved-task.ts) and the frames
// (render-task.ts), and no engine, no `@beff/aula` and no code of a video. A prebuilt page has no isolation worker, so its
// imports are static.

// oxlint-disable-next-line import/no-unassigned-import -- the polyfills of the supported browsers (vite.ts), first
import "virtual:polyfills";
import { Capabilities } from "@beff/diy";
import { memoryStorage } from "aula-engine";
import { crashOf } from "aula-ui/crash";

import { sharedModule } from "../pool/phonon-wasm.ts";
import { serveWorker } from "../pool/serve.ts";
import type { TaskModules } from "../pool/tasks.ts";
import { SAMPLER_NAME } from "../pool/voice-files.ts";
import { workerClock, workerScope } from "../pool/worker-scope.ts";
import { PAINT_TIMES } from "../render/protocol.ts";
import * as render from "../render/render-task.ts";
import type { SavedIo } from "./host.ts";
import * as saved from "./saved-task.ts";

const MODULES: Readonly<Record<string, TaskModules["render"] | TaskModules["saved"]>> = { render, saved };

/** The `shared` of the page: `services` gives it. */
const page = Promise.withResolvers<(name: string) => Promise<unknown>>();

/** The values of this worker: they live as long as the worker. */
const runStorage = memoryStorage();

const capabilities = Capabilities.create<SavedIo>({
  runStorage,
  assets: {
    wasm: async (url) => sharedModule(await (await page.promise)(SAMPLER_NAME), url.href),
    hosted: (file) => Promise.resolve({ _tag: "Left", left: `a prebuilt page reads no hosted file (${file.name})` }),
  },
  clock: workerClock,
  http: (url, init) =>
    fetch(url, {
      method: init?.method ?? "GET",
      headers: init?.headers ?? {},
      ...(init?.body == null ? {} : { body: init.body }),
      ...(init?.signal == null ? {} : { signal: init.signal }),
    }),
});

// The milliseconds of each paint of the render task, for a benchmark (`pnpm bench:fps`).
Object.defineProperty(self, "aulaPaintTimes", { get: () => runStorage.get(PAINT_TIMES) });

serveWorker(capabilities, workerScope([]), {
  load: (module) => {
    const found = MODULES[module];
    if (found == null) throw new Error(`the worker of a prebuilt page has no task module ${module}`);
    return Promise.resolve({ ...found });
  },
  services: (shared) => {
    page.resolve(shared);
    return capabilities;
  },
  describe: (error) => Promise.resolve(crashOf(error, null)),
});
