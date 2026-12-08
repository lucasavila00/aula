// The runtime of the Phonon voices in a worker of the player's pool (#934): the raw module of
// `phonon-tts`, with the SIMD build (no Relaxed SIMD: it can give other bits on another CPU).
// The worker of the first cue of a Phonon voice on an isolated page loads the thread build
// (`phonon-tts/raw-threads`, a pnpm patch until xn-ptts#429): its first sentence plays sooner.
// The other workers load the one-thread build, as the CLI does. Both builds give the same
// samples (tests/phonon.spec.ts of web-tests), so the worker of a cue does not change its sound.

import type { PhononRuntime } from "@beff/aula-narration/narrator";
import oneThread from "phonon-tts/wasm/phonon_tts_simd_bg.wasm?url";
import threaded from "phonon-tts/wasm-threads/phonon_tts_simd_bg.wasm?url";

/** The threads of the thread build in all, with the one that owns the model: Phonon's own
 * default. Past a few threads, the hand-out of the small operators costs more than it saves. */
const THREADS = 3;

/** The one-thread build. */
export async function oneThreadRuntime(): Promise<PhononRuntime> {
  const raw = await import("phonon-tts/raw");
  await raw.default({ module_or_path: oneThread });
  return raw;
}

/** The thread build, with `threads` threads in all (at most the cores of the device). */
export async function threadRuntime(cores: number, threads = THREADS): Promise<PhononRuntime> {
  const raw = await import("phonon-tts/raw-threads");
  await raw.default({ module_or_path: threaded });
  const helpers = Math.max(1, Math.min(threads, cores) - 1);
  // rayon's Web Workers first, then Phonon's CPU pool on them; both before the model loads.
  await raw.initThreadPool(helpers);
  raw.start_cpu_pool(helpers);
  return raw;
}
