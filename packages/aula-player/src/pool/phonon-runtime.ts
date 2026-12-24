// The runtime of the Phonon voices in a worker of the player's pool (#934): the raw module of
// `phonon-tts`, with the SIMD build (no Relaxed SIMD: it can give other bits on another CPU).
// The worker of the first cue of a Phonon voice on an isolated page loads the thread build
// (`phonon-tts/raw-threads`): its first sentence plays sooner.
// The other workers load the one-thread build, as the CLI does. Both builds give the same
// samples (tests/phonon.spec.ts of web-tests), so the worker of a cue does not change its sound.
// The worker gets the compiled module of its build from the page (phonon-wasm.ts): it does not
// fetch or compile the WebAssembly file itself.

import { inStep } from "aula-engine";
import type { PhononRuntime } from "aula-voice";

/** The threads of the thread build in all, with the one that owns the model: Phonon's own
 * default. Past a few threads, the hand-out of the small operators costs more than it saves. */
export const THREADS = 3;

/** The parts of the thread build (`phonon-tts/raw-threads`) that the runtime uses. */
export interface ThreadBuild extends PhononRuntime {
  default(options: { module_or_path: WebAssembly.Module }): Promise<unknown>;
  initThreadPool(threads: number): Promise<unknown>;
  start_cpu_pool(workers: number): number;
}

/** The module of the thread build. */
export const threadBuild = (): Promise<ThreadBuild> => import("phonon-tts/raw-threads");

// An error of a step goes up as `<step> failed: <message>`, with the error as its `cause` (#990):
// `wasm load`, `thread pool start` and `cpu pool start`.

/** The compiled module of a build, from the page. */
export type CompiledBuild = () => Promise<WebAssembly.Module>;

/** The one-thread build, from its compiled `module`. */
export async function oneThreadRuntime(module: CompiledBuild): Promise<PhononRuntime> {
  return inStep("wasm load", async () => {
    const [raw, compiled] = await Promise.all([import("phonon-tts/raw"), module()]);
    await raw.default({ module_or_path: compiled });
    return raw;
  });
}

/** The thread build (`build`: `threadBuild`) from its compiled `module`,
 * with `threads` threads in all (at most the cores of the device). */
export async function threadRuntime(
  module: CompiledBuild,
  cores: number,
  threads: number,
  build: () => Promise<ThreadBuild>,
): Promise<PhononRuntime> {
  const raw = await inStep("wasm load", async () => {
    const [loaded, compiled] = await Promise.all([build(), module()]);
    await loaded.default({ module_or_path: compiled });
    return loaded;
  });
  const helpers = Math.max(1, Math.min(threads, cores) - 1);
  // rayon's Web Workers first, then Phonon's CPU pool on them; both before the model loads.
  await inStep("thread pool start", () => raw.initThreadPool(helpers));
  await inStep("cpu pool start", () => raw.start_cpu_pool(helpers));
  return raw;
}
