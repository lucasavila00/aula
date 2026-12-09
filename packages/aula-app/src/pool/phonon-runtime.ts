// The runtime of the Phonon voices in a worker of the player's pool (#934): the raw module of
// `phonon-tts`, with the SIMD build (no Relaxed SIMD: it can give other bits on another CPU).
// The worker of the first cue of a Phonon voice on an isolated page loads the thread build
// (`phonon-tts/raw-threads`, a pnpm patch until xn-ptts#429): its first sentence plays sooner.
// The other workers load the one-thread build, as the CLI does. Both builds give the same
// samples (tests/phonon.spec.ts of web-tests), so the worker of a cue does not change its sound.

import { inStep } from "@beff/aula-core/errors";
import type { PhononRuntime } from "@beff/aula-narration/narrator";
import oneThread from "phonon-tts/wasm/phonon_tts_simd_bg.wasm?url";
import threaded from "phonon-tts/wasm-threads/phonon_tts_simd_bg.wasm?url";

/** The threads of the thread build in all, with the one that owns the model: Phonon's own
 * default. Past a few threads, the hand-out of the small operators costs more than it saves. */
const THREADS = 3;

/** The parts of the thread build (`phonon-tts/raw-threads`) that the runtime uses. */
export interface ThreadBuild extends PhononRuntime {
  default(options: { module_or_path: string }): Promise<unknown>;
  initThreadPool(threads: number): Promise<unknown>;
  start_cpu_pool(workers: number): number;
}

// An error of a step goes up as `<step> failed: <message>`, with the error as its `cause` (#990):
// `wasm load`, `thread pool start` and `cpu pool start`.

/** The one-thread build. */
export async function oneThreadRuntime(): Promise<PhononRuntime> {
  return inStep("wasm load", async () => {
    const raw = await import("phonon-tts/raw");
    await raw.default({ module_or_path: oneThread });
    return raw;
  });
}

/** The thread build (`build`: the module `phonon-tts/raw-threads`), with `threads` threads in all
 * (at most the cores of the device). */
export async function threadRuntime(
  cores: number,
  threads = THREADS,
  build: () => Promise<ThreadBuild> = () => import("phonon-tts/raw-threads"),
): Promise<PhononRuntime> {
  const raw = await inStep("wasm load", async () => {
    const loaded = await build();
    await loaded.default({ module_or_path: threaded });
    return loaded;
  });
  const helpers = Math.max(1, Math.min(threads, cores) - 1);
  // rayon's Web Workers first, then Phonon's CPU pool on them; both before the model loads.
  await inStep("thread pool start", () => raw.initThreadPool(helpers));
  await inStep("cpu pool start", () => raw.start_cpu_pool(helpers));
  return raw;
}
